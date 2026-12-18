import supertest from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import { bearerFor, bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../test/int-helpers';
import { deviceKeyPair, mobileSignIn, TEST_PIN, testDevice, type TestDevice } from '../../test/mobile-session';

const PREFIX = 't9m_';
const PASSWORD = 'Test@12345';
const leader = `${PREFIX}leader`;

let ctx: HttpContext;
let http: ReturnType<typeof supertest>;
let leaderId: bigint;
let operatorId: bigint;
let admin: string;

const view = async (id: bigint = leaderId) => {
  const r = await http.get(`/api/users/${id}`).set('Authorization', admin);
  expect(r.status).toBe(200);
  return r.body;
};

const bind = async (device: TestDevice = testDevice()) => {
  const r = await mobileSignIn(http, leader, PASSWORD, device);
  if (r.status !== 200) throw new Error(`bind failed: ${r.status} ${JSON.stringify(r.body)}`);
  return { device, deviceId: r.body.device.id as string, accessToken: r.body.accessToken as string };
};

const pinLogin = async (deviceId: string, device: TestDevice) => {
  const challenge = (await http.post('/api/auth/pin/challenge').send({ deviceId })).body.challenge as string;
  return http.post('/api/auth/pin/login').send({ deviceId, challenge, signature: device.key.sign(challenge), pin: TEST_PIN });
};

beforeAll(async () => {
  ctx = await bootHttpContext();
  http = supertest(ctx.app.getHttpServer());
  const ids = await createTestUsers(
    ctx.sql,
    [
      { username: leader, role: 'TEAM_LEADER' },
      { username: `${PREFIX}admin`, role: 'ADMIN' },
      { username: `${PREFIX}operator`, role: 'OPERATOR' },
    ],
    await hashPassword(PASSWORD),
  );
  leaderId = ids.get(leader)!;
  operatorId = ids.get(`${PREFIX}operator`)!;
  admin = await bearerFor(ctx.http, `${PREFIX}admin`, PASSWORD);
  await ctx.sql`update "Users" set "EmployeeCode" = 'T9M-LEAD', "Phone" = '0812345678' where "Id" = ${leaderId}`;
});

beforeEach(async () => {
  await ctx.sql`delete from "AuthCodeRequests" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "Notifications" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "PushTokens" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "RefreshTokens" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "UserDevices" where "UserId" = ${leaderId}`;
  await ctx.sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)}, "PinHash" = null, "PinSetAt" = null,
                "SelfServiceFailedCount" = 0, "SelfServiceLockedAt" = null, "LastSelfResetAt" = null where "Id" = ${leaderId}`;
});

afterAll(async () => {
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.close();
});

describe('mobileAccess on the users page', () => {
  it('mobileAccess reports pending, active after binding, unbound after unbind, locked after five failures', async () => {
    await ctx.sql`update "Users" set "PasswordHash" = null where "Id" = ${leaderId}`;
    const pending = await view();
    expect(pending.employeeCode).toBe('T9M-LEAD');
    expect(pending.mobileAccess).toEqual({
      state: 'pending',
      boundDeviceCount: 0,
      lastBoundAt: null,
      lastSelfResetAt: null,
      selfServiceLocked: false,
      pendingActivationRequestId: null,
    });

    await ctx.sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)} where "Id" = ${leaderId}`;
    const b = await bind();
    const active = (await view()).mobileAccess;
    expect(active).toMatchObject({ state: 'active', boundDeviceCount: 1, lastBoundAt: expect.any(String) });

    await http.delete(`/api/auth/devices/${b.deviceId}`).set('Authorization', `Bearer ${b.accessToken}`);
    expect((await view()).mobileAccess).toMatchObject({ state: 'unbound', boundDeviceCount: 0 });

    for (let i = 0; i < 5; i++) {
      await http.post('/api/auth/password-reset/request').send({
        employeeCode: 'T9M-LEAD',
        phone: '0899999999',
        pin: TEST_PIN,
        installationId: b.device.installationId,
      });
    }
    expect((await view()).mobileAccess.selfServiceLocked).toBe(true);
  });

  it('lists mobileAccess in GET /users for team leaders only', async () => {
    const r = await http.get('/api/users').query({ q: PREFIX, pageSize: 50 }).set('Authorization', admin);
    const byId = new Map(r.body.data.map((u: { id: string }) => [u.id, u]));
    expect((byId.get(String(leaderId)) as { mobileAccess: { state: string } }).mobileAccess.state).toBe('unbound');
    expect((byId.get(String(operatorId)) as { mobileAccess: unknown }).mobileAccess).toBeNull();
  });

  it('shows the open activation request', async () => {
    await ctx.sql`update "Users" set "PasswordHash" = null where "Id" = ${leaderId}`;
    const device = testDevice();
    const asked = await http.post('/api/auth/activation/request').send({
      employeeCode: 'T9M-LEAD',
      phone: '0812345678',
      installationId: device.installationId,
      platform: 1,
      pushToken: 't9m-fcm-token',
    });
    expect(asked.status).toBe(200);
    expect((await view()).mobileAccess.pendingActivationRequestId).toBe(asked.body.requestId);
  });

  it('reset-access returns the account to pending and disables PIN and biometric login', async () => {
    const b = await bind();
    const key = deviceKeyPair();
    const challenge = (await http.post('/api/auth/biometric/challenge').send({ deviceId: b.deviceId })).body.challenge as string;
    const enabled = await http.post('/api/auth/biometric/enable').set('Authorization', `Bearer ${b.accessToken}`).send({
      deviceId: b.deviceId, challenge, signature: key.sign(challenge), publicKey: key.publicKey, currentPin: TEST_PIN,
      deviceSignature: b.device.key.sign(`biometric-enable:${challenge}:${key.publicKey}`),
    });
    expect(enabled.status).toBe(204);
    const asked = await http.post('/api/auth/password-reset/request').send({
      employeeCode: 'T9M-LEAD',
      phone: '0812345678',
      pin: TEST_PIN,
      installationId: b.device.installationId,
    });
    expect(asked.status).toBe(409);
    await ctx.sql`update "Users" set "SelfServiceFailedCount" = 3 where "Id" = ${leaderId}`;
    await ctx.sql`insert into "AuthCodeRequests" ("UserId", "Purpose", "Status", "InstallationId", "RequestExpiresAt")
                  values (${leaderId}, 1, 1, ${b.device.installationId}, now() + interval '1 hour')`;

    const r = await http.post(`/api/users/${leaderId}/reset-access`).set('Authorization', admin);
    expect(r.status).toBe(200);
    expect(r.body.mobileAccess).toMatchObject({ state: 'pending', boundDeviceCount: 0, pendingActivationRequestId: null });

    const [user] = await ctx.sql`select "PasswordHash", "PinHash", "SelfServiceFailedCount" from "Users" where "Id" = ${leaderId}`;
    expect(user).toEqual({ PasswordHash: null, PinHash: null, SelfServiceFailedCount: 0 });
    const [open] = await ctx.sql`select count(*)::int as count from "AuthCodeRequests" where "UserId" = ${leaderId} and "Status" in (1, 2)`;
    expect(open.count).toBe(0);
    const pin = await pinLogin(b.deviceId, b.device);
    expect([pin.status, pin.body.code]).toEqual([401, 'DEVICE_REVOKED']);
    const biometricChallenge = (await http.post('/api/auth/biometric/challenge').send({ deviceId: b.deviceId })).body.challenge as string;
    const biometric = await http.post('/api/auth/biometric/login').send({ deviceId: b.deviceId, challenge: biometricChallenge, signature: key.sign(biometricChallenge) });
    expect([biometric.status, biometric.body.code]).toEqual([401, 'DEVICE_REVOKED']);
    const [device] = await ctx.sql`select "BiometricPublicKey" from "UserDevices" where "Id" = ${b.deviceId}`;
    expect(device.BiometricPublicKey).toBeNull();
    expect((await http.post('/api/auth/login').send({ username: leader, password: PASSWORD })).status).toBe(401);
  });

  it('reset-access on another role answers MOBILE_ACCESS_NOT_APPLICABLE', async () => {
    const r = await http.post(`/api/users/${operatorId}/reset-access`).set('Authorization', admin);
    expect([r.status, r.body.code]).toEqual([400, 'MOBILE_ACCESS_NOT_APPLICABLE']);
  });

  it('unlock-self-service clears the lock', async () => {
    await ctx.sql`update "Users" set "SelfServiceFailedCount" = 5, "SelfServiceLockedAt" = now() where "Id" = ${leaderId}`;
    expect((await view()).availableActions).toContain('unlock-self-service');

    const r = await http.post(`/api/users/${leaderId}/unlock-self-service`).set('Authorization', admin);
    expect(r.status).toBe(200);
    expect(r.body.mobileAccess.selfServiceLocked).toBe(false);
    expect(r.body.availableActions).not.toContain('unlock-self-service');
    const [user] = await ctx.sql`select "SelfServiceFailedCount" from "Users" where "Id" = ${leaderId}`;
    expect(user.SelfServiceFailedCount).toBe(0);
  });

  it('reports the last self reset time', async () => {
    await ctx.sql`update "Users" set "LastSelfResetAt" = '2026-12-15T03:00:00Z' where "Id" = ${leaderId}`;
    expect((await view()).mobileAccess.lastSelfResetAt).toBe('2026-12-15T03:00:00.000Z');
  });

  it('availableActions offer reset-access only for team leaders', async () => {
    expect((await view()).availableActions).toContain('reset-access');
    expect((await view(operatorId)).availableActions).not.toContain('reset-access');
  });
});
