import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyAccessToken } from '../../../common/auth/access-token';
import { hashPassword } from '../../../common/auth/password';
import { bootHttpContext, createTestUsers, dropTestUsers, eventually, type HttpContext } from '../../../test/int-helpers';
import { deviceKeyPair, mobileSignIn, TEST_PIN, testDevice, type TestDevice } from '../../../test/mobile-session';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { AuthService } from '../auth.service';
import { PinAuthService } from './pin-auth.service';
import { SelfServiceIdentityService } from './self-service-identity.service';
import { streamUrlKey } from '../../streaming/url-seal';
import { sealPinChallenge } from './pin-challenge';

const PREFIX = 't6p_';
const PASSWORD = 'Test@12345';
const leader = `${PREFIX}leader`;
const PHONE = '0812345678';
const NEW_PIN = '582941';
const ATTACKER_PIN = '369258';

let ctx: HttpContext;
let http: ReturnType<typeof supertest>;
let leaderId: bigint;

type Bound = { device: TestDevice; deviceId: string; accessToken: string };

const bind = async (device: TestDevice = testDevice()): Promise<Bound> => {
  const r = await mobileSignIn(http, leader, PASSWORD, device);
  if (r.status !== 200) throw new Error(`bind failed: ${r.status} ${JSON.stringify(r.body)}`);
  return { device, deviceId: r.body.device.id as string, accessToken: r.body.accessToken as string };
};

const challengeFor = async (deviceId: string): Promise<string> => {
  const r = await http.post('/api/auth/pin/challenge').send({ deviceId });
  expect(r.status).toBe(200);
  expect(r.body.expiresIn).toBe(60);
  return r.body.challenge as string;
};

const pinLogin = async (b: Bound, pin = TEST_PIN, challenge?: string, signer = b.device.key) => {
  const c = challenge ?? (await challengeFor(b.deviceId));
  return http.post('/api/auth/pin/login').send({ deviceId: b.deviceId, challenge: c, signature: signer.sign(c), pin });
};

const pinReset = async (
  b: Bound,
  opts: { phone?: string; signer?: TestDevice['key']; newPin?: string; challenge?: string } = {},
) => {
  const c = opts.challenge ?? (await challengeFor(b.deviceId));
  return http.post('/api/auth/pin/reset').send({
    deviceId: b.deviceId,
    employeeCode: 'T6P-LEAD',
    phone: opts.phone ?? PHONE,
    challenge: c,
    signature: (opts.signer ?? b.device.recovery).sign(c),
    newPin: opts.newPin ?? NEW_PIN,
  });
};

const deviceState = async (deviceId: string) => {
  const [row] = await ctx.sql`select "PinFailedCount", "PinLockedAt" from "UserDevices" where "Id" = ${deviceId}`;
  return row;
};

beforeAll(async () => {
  ctx = await bootHttpContext();
  http = supertest(ctx.app.getHttpServer());
  const ids = await createTestUsers(ctx.sql, [{ username: leader, role: 'TEAM_LEADER' }], await hashPassword(PASSWORD));
  leaderId = ids.get(leader)!;
  await ctx.sql`update "Users" set "EmployeeCode" = 'T6P-LEAD', "Phone" = ${PHONE} where "Id" = ${leaderId}`;
});

beforeEach(async () => {
  await ctx.sql`delete from "Notifications" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "PushTokens" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "RefreshTokens" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "UserDevices" where "UserId" = ${leaderId}`;
  await ctx.sql`update "Users" set "Status" = 1, "SelfServiceFailedCount" = 0, "SelfServiceLockedAt" = null where "Id" = ${leaderId}`;
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.close();
});

describe('pin login', () => {
  it('pin login issues tokens', async () => {
    const b = await bind();
    const r = await pinLogin(b);

    expect(r.status).toBe(200);
    expect(typeof r.body.refreshToken).toBe('string');
    expect((await verifyAccessToken(r.body.accessToken))?.did).toBe(b.deviceId);
  });

  it('challenge for a device that does not exist looks the same', async () => {
    const r = await http.post('/api/auth/pin/challenge').send({ deviceId: '987654321' });
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(['challenge', 'expiresIn']);
  });

  it('wrong pin counts down remainingAttempts', async () => {
    const b = await bind();

    const first = await pinLogin(b, '999999');
    const second = await pinLogin(b, '999999');

    expect([first.status, first.body.code, first.body.details.remainingAttempts]).toEqual([401, 'PIN_INVALID', 4]);
    expect(second.body.details.remainingAttempts).toBe(3);
    expect((await deviceState(b.deviceId)).PinFailedCount).toBe(2);
  });

  it('fifth wrong pin locks and correct pin then answers 423', async () => {
    const b = await bind();
    for (let i = 0; i < 4; i++) expect((await pinLogin(b, '999999')).status).toBe(401);

    const fifth = await pinLogin(b, '999999');
    expect([fifth.status, fifth.body.code]).toEqual([423, 'DEVICE_PIN_LOCKED']);
    expect((await deviceState(b.deviceId)).PinLockedAt).not.toBeNull();

    const right = await pinLogin(b);
    expect([right.status, right.body.code]).toEqual([423, 'DEVICE_PIN_LOCKED']);
  });

  it('a correct pin resets the failure count', async () => {
    const b = await bind();
    await pinLogin(b, '999999');
    expect((await pinLogin(b)).status).toBe(200);
    expect((await deviceState(b.deviceId)).PinFailedCount).toBe(0);
  });

  it('rejects a replayed challenge', async () => {
    const b = await bind();
    const c = await challengeFor(b.deviceId);

    expect((await pinLogin(b, TEST_PIN, c)).status).toBe(200);
    const replay = await pinLogin(b, TEST_PIN, c);
    expect([replay.status, replay.body.code]).toEqual([401, 'PIN_CHALLENGE_INVALID']);
  });

  it('rejects a challenge sealed for another device', async () => {
    const a = await bind();
    const b = await bind();
    const r = await pinLogin(a, TEST_PIN, await challengeFor(b.deviceId));
    expect([r.status, r.body.code]).toEqual([401, 'PIN_CHALLENGE_INVALID']);
  });

  it('rejects an expired challenge', async () => {
    const b = await bind();
    const old = sealPinChallenge(BigInt(b.deviceId), streamUrlKey(), new Date(Date.now() - 61_000));
    const r = await pinLogin(b, TEST_PIN, old);
    expect([r.status, r.body.code]).toEqual([401, 'PIN_CHALLENGE_INVALID']);
  });

  it('rejects a signature from another key', async () => {
    const b = await bind();
    const r = await pinLogin(b, TEST_PIN, undefined, deviceKeyPair());
    expect([r.status, r.body.code]).toEqual([401, 'PIN_CHALLENGE_INVALID']);
  });

  it('rejects the recovery key for daily login', async () => {
    const b = await bind();
    const r = await pinLogin(b, TEST_PIN, undefined, b.device.recovery);
    expect([r.status, r.body.code]).toEqual([401, 'PIN_CHALLENGE_INVALID']);
  });

  it('an unbound device answers DEVICE_REVOKED', async () => {
    const b = await bind();
    await http.delete(`/api/auth/devices/${b.deviceId}`).set('Authorization', `Bearer ${b.accessToken}`);
    const r = await pinLogin(b);
    expect([r.status, r.body.code]).toEqual([401, 'DEVICE_REVOKED']);
  });

  it('a suspended account answers DEVICE_REVOKED', async () => {
    const b = await bind();
    await ctx.sql`update "Users" set "Status" = 2 where "Id" = ${leaderId}`;
    const r = await pinLogin(b);
    expect([r.status, r.body.code]).toEqual([401, 'DEVICE_REVOKED']);
  });

  it('a challenge for a device that does not exist answers PIN_CHALLENGE_INVALID', async () => {
    const b = await bind();
    const missing = { ...b, deviceId: '987654321' };
    const r = await pinLogin(missing);
    expect([r.status, r.body.code]).toEqual([401, 'PIN_CHALLENGE_INVALID']);
  });

  it('signing in a bound device refuses a suspended account or a revoked device', async () => {
    const b = await bind();
    const auth = ctx.app.get(AuthService);
    await ctx.sql`update "Users" set "Status" = 2 where "Id" = ${leaderId}`;
    await expect(auth.signInBoundDevice(leaderId, BigInt(b.deviceId))).rejects.toMatchObject({ code: 'DEVICE_REVOKED' });
    await ctx.sql`update "Users" set "Status" = 1 where "Id" = ${leaderId}`;
    await ctx.sql`update "UserDevices" set "IsRevoked" = true where "Id" = ${b.deviceId}`;
    await expect(auth.signInBoundDevice(leaderId, BigInt(b.deviceId))).rejects.toMatchObject({ code: 'DEVICE_REVOKED' });
  });

  it('rebinding with password unlocks a pin-locked device', async () => {
    const b = await bind();
    await ctx.sql`update "UserDevices" set "PinLockedAt" = now(), "PinFailedCount" = 5 where "Id" = ${b.deviceId}`;

    const again = await bind(b.device);
    expect(again.deviceId).toBe(b.deviceId);
    expect((await pinLogin(again)).status).toBe(200);
  });
});

describe('pin change', () => {
  it('changes the pin and tells the other bound device', async () => {
    const other = await bind();
    const b = await bind();

    const r = await http
      .post('/api/auth/pin/change')
      .set('Authorization', `Bearer ${b.accessToken}`)
      .send({ currentPin: TEST_PIN, newPin: NEW_PIN });

    expect(r.status).toBe(204);
    expect((await pinLogin(b, NEW_PIN)).status).toBe(200);
    expect((await pinLogin(other, TEST_PIN)).status).toBe(401);
    const [notice] = await ctx.sql`select "Data" from "Notifications" where "UserId" = ${leaderId} and "Data"->>'event' = 'pin-changed'`;
    expect(notice.Data).toEqual({ event: 'pin-changed', deviceId: b.deviceId });
  });

  it('pin change with wrong current pin counts toward the device lock', async () => {
    const b = await bind();
    const r = await http
      .post('/api/auth/pin/change')
      .set('Authorization', `Bearer ${b.accessToken}`)
      .send({ currentPin: '999999', newPin: NEW_PIN });

    expect([r.status, r.body.code]).toEqual([401, 'PIN_INVALID']);
    expect((await deviceState(b.deviceId)).PinFailedCount).toBe(1);
  });

  it('needs a token of a bound device', async () => {
    const web = await http.post('/api/auth/login').send({ username: leader, password: PASSWORD });
    expect(web.status).toBe(200);
    const fromWeb = await http
      .post('/api/auth/pin/change')
      .set('Authorization', `Bearer ${web.body.accessToken as string}`)
      .send({ currentPin: TEST_PIN, newPin: NEW_PIN });
    expect([fromWeb.status, fromWeb.body.code]).toEqual([403, 'FORBIDDEN']);

    const b = await bind();
    await ctx.sql`update "UserDevices" set "BoundAt" = null, "PublicKey" = null, "RecoveryPublicKey" = null where "Id" = ${b.deviceId}`;
    const unbound = await http
      .post('/api/auth/pin/change')
      .set('Authorization', `Bearer ${b.accessToken}`)
      .send({ currentPin: TEST_PIN, newPin: NEW_PIN });
    expect([unbound.status, unbound.body.code]).toEqual([401, 'DEVICE_REVOKED']);

    const leaderId = (await ctx.sql`select "Id" from "Users" where "Username" = ${leader}`)[0].Id as bigint;
    await expect(
      ctx.app.get(PinAuthService).change(leaderId, BigInt(b.deviceId), { currentPin: TEST_PIN, newPin: NEW_PIN }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('a weak new pin answers PIN_TOO_WEAK', async () => {
    const b = await bind();
    const r = await http
      .post('/api/auth/pin/change')
      .set('Authorization', `Bearer ${b.accessToken}`)
      .send({ currentPin: TEST_PIN, newPin: '000000' });
    expect([r.status, r.body.code]).toEqual([400, 'PIN_TOO_WEAK']);
  });
});

describe('pin reset with the recovery key', () => {
  it('pin reset accepts the recovery key and rejects the daily key', async () => {
    const b = await bind();
    await ctx.sql`update "UserDevices" set "PinLockedAt" = now(), "PinFailedCount" = 5 where "Id" = ${b.deviceId}`;
    const disconnect = vi.spyOn(ctx.app.get(RealtimeGateway), 'revokeDeviceSessions');

    const daily = await pinReset(b, { signer: b.device.key });
    expect([daily.status, daily.body.code]).toEqual([400, 'SELF_SERVICE_INVALID']);

    const ok = await pinReset(b);
    expect(ok.status).toBe(200);
    expect(typeof ok.body.refreshToken).toBe('string');
    expect((await deviceState(b.deviceId))).toEqual({ PinFailedCount: 0, PinLockedAt: null });
    expect((await pinLogin(b, NEW_PIN)).status).toBe(200);
    const [user] = await ctx.sql`select "LastSelfResetAt", "SelfServiceFailedCount" from "Users" where "Id" = ${leaderId}`;
    expect(user.LastSelfResetAt).not.toBeNull();
    expect(user.SelfServiceFailedCount).toBe(0);
    expect(disconnect).not.toHaveBeenCalled();
  });

  it('pin reset with wrong phone counts toward the self-service lock', async () => {
    const b = await bind();
    const r = await pinReset(b, { phone: '0899999999' });

    expect([r.status, r.body.code]).toEqual([400, 'SELF_SERVICE_INVALID']);
    const [user] = await ctx.sql`select "SelfServiceFailedCount" from "Users" where "Id" = ${leaderId}`;
    expect(user.SelfServiceFailedCount).toBe(1);
  });

  it('a weak new pin answers PIN_TOO_WEAK before any identity check', async () => {
    const b = await bind();
    const r = await pinReset(b, { newPin: '000000' });
    expect([r.status, r.body.code]).toEqual([400, 'PIN_TOO_WEAK']);
    const [user] = await ctx.sql`select "SelfServiceFailedCount" from "Users" where "Id" = ${leaderId}`;
    expect(user.SelfServiceFailedCount).toBe(0);
  });

  it('a challenge resets the pin only once', async () => {
    const b = await bind();
    const c = await challengeFor(b.deviceId);
    expect((await pinReset(b, { challenge: c })).status).toBe(200);
    const again = await pinReset(b, { challenge: c });
    expect([again.status, again.body.code]).toEqual([401, 'PIN_CHALLENGE_INVALID']);
  });

  it('a device revoked while the identity is checked answers DEVICE_REVOKED', async () => {
    const b = await bind();
    const identity = ctx.app.get(SelfServiceIdentityService);
    const verify = identity.verify.bind(identity);
    vi.spyOn(identity, 'verify').mockImplementation(async (input, secret) => {
      const user = await verify(input, secret);
      await ctx.sql`update "UserDevices" set "IsRevoked" = true where "Id" = ${b.deviceId}`;
      return user;
    });
    const r = await pinReset(b);
    expect([r.status, r.body.code]).toEqual([401, 'DEVICE_REVOKED']);
  });

  it('pin reset cannot use a device of another account', async () => {
    const b = await bind();
    const r = await pinReset({ ...b, deviceId: '987654321' });
    expect([r.status, r.body.code]).toEqual([400, 'SELF_SERVICE_INVALID']);
  });
});

describe('revoke another device with the recovery key', () => {
  const signedRevoke = async (signer: Bound, targetDeviceId: string, opts: { key?: TestDevice['key']; challenge?: string } = {}) => {
    const c = opts.challenge ?? (await challengeFor(signer.deviceId));
    return http.post('/api/auth/device-binding/revoke').send({
      deviceId: signer.deviceId,
      challenge: c,
      signature: (opts.key ?? signer.device.recovery).sign(c),
      targetDeviceId,
    });
  };

  const boundState = async (deviceId: string) => {
    const [row] = await ctx.sql`select "IsRevoked", "BoundAt" is not null as "bound" from "UserDevices" where "Id" = ${deviceId}`;
    return row;
  };

  it('the owner revokes a device that replaced the account PIN, then resets the PIN', async () => {
    const owner = await bind();
    const attacker = await mobileSignIn(http, leader, PASSWORD, testDevice(), { pin: ATTACKER_PIN });
    expect(attacker.status).toBe(200);
    const attackerId = attacker.body.device.id as string;
    expect((await pinLogin(owner)).body.code).toBe('PIN_INVALID');
    const disconnect = vi.spyOn(ctx.app.get(RealtimeGateway), 'revokeDeviceSessions');

    const r = await signedRevoke(owner, attackerId);

    expect(r.status).toBe(204);
    const [row] = await ctx.sql`select "IsRevoked", "BoundAt", "PublicKey" from "UserDevices" where "Id" = ${attackerId}`;
    expect(row).toEqual({ IsRevoked: true, BoundAt: null, PublicKey: null });
    const [live] = await ctx.sql`select count(*)::int as n from "RefreshTokens" where "UserDeviceId" = ${attackerId} and "RevokedAt" is null`;
    expect(live.n).toBe(0);
    expect(disconnect).toHaveBeenCalledWith(BigInt(attackerId), expect.objectContaining({ scope: 'device' }));
    expect((await pinReset(owner)).status).toBe(200);
    expect((await pinLogin(owner, NEW_PIN)).status).toBe(200);
    const audit = await eventually(async () => {
      const [found] = await ctx.sql`
        select "ResourceId", "Changes" from "AuditLogs"
        where "Action" = 'REVOKE_DEVICE_SIGNED' and "ActorUsername" = ${leader}
        order by "OccurredAt" desc limit 1`;
      return found;
    });
    expect(audit).toEqual({ ResourceId: leaderId, Changes: { deviceId: attackerId, signerDeviceId: owner.deviceId } });
  });

  it('the daily key cannot revoke a device', async () => {
    const owner = await bind();
    const other = await bind();
    const r = await signedRevoke(owner, other.deviceId, { key: owner.device.key });
    expect([r.status, r.body.code]).toEqual([401, 'PIN_CHALLENGE_INVALID']);
    expect(await boundState(other.deviceId)).toEqual({ IsRevoked: false, bound: true });
  });

  it('a challenge revokes only once', async () => {
    const owner = await bind();
    const other = await bind();
    const c = await challengeFor(owner.deviceId);
    expect((await signedRevoke(owner, other.deviceId, { challenge: c })).status).toBe(204);
    const again = await signedRevoke(owner, other.deviceId, { challenge: c });
    expect([again.status, again.body.code]).toEqual([401, 'PIN_CHALLENGE_INVALID']);
  });

  it('a revoked device cannot revoke', async () => {
    const owner = await bind();
    const other = await bind();
    expect((await http.delete(`/api/auth/devices/${owner.deviceId}`).set('Authorization', `Bearer ${other.accessToken}`)).status).toBe(200);
    const r = await signedRevoke(owner, other.deviceId);
    expect([r.status, r.body.code]).toEqual([401, 'DEVICE_REVOKED']);
    expect(await boundState(other.deviceId)).toEqual({ IsRevoked: false, bound: true });
  });

  it('a signer device that does not exist answers PIN_CHALLENGE_INVALID', async () => {
    const owner = await bind();
    const r = await signedRevoke({ ...owner, deviceId: '987654321' }, owner.deviceId);
    expect([r.status, r.body.code]).toEqual([401, 'PIN_CHALLENGE_INVALID']);
  });

  it('a suspended account cannot revoke', async () => {
    const owner = await bind();
    const other = await bind();
    await ctx.sql`update "Users" set "Status" = 2 where "Id" = ${leaderId}`;
    const r = await signedRevoke(owner, other.deviceId);
    expect([r.status, r.body.code]).toEqual([401, 'DEVICE_REVOKED']);
    expect(await boundState(other.deviceId)).toEqual({ IsRevoked: false, bound: true });
  });

  it('a device of another account or no device answers USER_DEVICE_NOT_FOUND', async () => {
    const otherUser = `${PREFIX}other`;
    await createTestUsers(ctx.sql, [{ username: otherUser, role: 'TEAM_LEADER' }], await hashPassword(PASSWORD));
    const foreign = await mobileSignIn(http, otherUser, PASSWORD);
    expect(foreign.status).toBe(200);
    const foreignId = foreign.body.device.id as string;
    const owner = await bind();

    const r = await signedRevoke(owner, foreignId);
    expect([r.status, r.body.code]).toEqual([404, 'USER_DEVICE_NOT_FOUND']);
    expect(await boundState(foreignId)).toEqual({ IsRevoked: false, bound: true });
    const missing = await signedRevoke(owner, '987654321');
    expect([missing.status, missing.body.code]).toEqual([404, 'USER_DEVICE_NOT_FOUND']);
  });
});
