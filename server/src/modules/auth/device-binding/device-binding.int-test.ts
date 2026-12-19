import { randomBytes } from 'node:crypto';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyAccessToken } from '../../../common/auth/access-token';
import { hashPassword, verifyPassword } from '../../../common/auth/password';
import { DRIZZLE } from '../../../db/db.constants';
import { bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../../test/int-helpers';
import { bindDevice, deviceBody, mobileSignIn, TEST_PIN, testDevice, type TestDevice } from '../../../test/mobile-session';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { streamUrlKey } from '../../streaming/url-seal';
import { credentialStampOf } from './binding-required';
import { sealBindingTicket } from './binding-ticket';

const PREFIX = 't5b_';
const PASSWORD = 'Test@12345';
const leader = `${PREFIX}leader`;
const admin = `${PREFIX}admin`;

let ctx: HttpContext;
let http: ReturnType<typeof supertest>;
let leaderId: bigint;
let adminToken: string;

const login = (device: TestDevice) =>
  http.post('/api/auth/login').send({ username: leader, password: PASSWORD, device: deviceBody(device) });

const ticketFor = async (device: TestDevice, purpose: 'login' | 'activation', at = new Date()) =>
  sealBindingTicket(
    {
      userId: leaderId,
      installationId: device.installationId,
      platform: device.platform,
      deviceName: null,
      purpose,
      ssoVersion: null,
      stamp: await credentialStampOf(ctx.app.get(DRIZZLE), leaderId),
    },
    streamUrlKey(),
    at,
  );

const deviceRow = async (installationId: string) => {
  const [row] = await ctx.sql`
    select "Id", "IsRevoked", "PublicKey", "RecoveryPublicKey", "BoundAt" from "UserDevices"
    where "UserId" = ${leaderId} and "InstallationId" = ${installationId}`;
  return row;
};

beforeAll(async () => {
  ctx = await bootHttpContext();
  http = supertest(ctx.app.getHttpServer());
  const ids = await createTestUsers(
    ctx.sql,
    [
      { username: leader, role: 'TEAM_LEADER' },
      { username: admin, role: 'ADMIN' },
    ],
    await hashPassword(PASSWORD),
  );
  leaderId = ids.get(leader)!;
  adminToken = (await http.post('/api/auth/login').send({ username: admin, password: PASSWORD })).body.accessToken;
});

beforeEach(async () => {
  await ctx.sql`delete from "Notifications" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "PushTokens" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "RefreshTokens" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "UserDevices" where "UserId" = ${leaderId}`;
  await ctx.sql`update "Users" set "Status" = 1, "PinHash" = null, "PinSetAt" = null, "FailedLoginCount" = 0, "LockedUntil" = null
                where "Id" = ${leaderId}`;
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.close();
});

describe('device binding', () => {
  it('password login with device returns a binding ticket and no tokens', async () => {
    const device = testDevice();
    const r = await login(device);

    expect(r.status).toBe(200);
    expect(typeof r.body.bindingTicket).toBe('string');
    expect(r.body).toMatchObject({ expiresIn: 600, boundDevices: [], pinSet: false });
    expect(r.body.accessToken).toBeUndefined();
    expect(r.body.refreshToken).toBeUndefined();
    const [count] = await ctx.sql`select count(*)::int as n from "RefreshTokens" where "UserId" = ${leaderId}`;
    expect(count.n).toBe(0);
  });

  it('binding issues tokens with did and stores both keys', async () => {
    const device = testDevice();
    const r = await mobileSignIn(http, leader, PASSWORD, device, { pushToken: `t5b-push-${randomBytes(8).toString('hex')}` });

    expect(r.status).toBe(200);
    expect(typeof r.body.refreshToken).toBe('string');
    expect(r.body.device.installationId).toBe(device.installationId);
    expect((await verifyAccessToken(r.body.accessToken))?.did).toBe(r.body.device.id);
    const row = await deviceRow(device.installationId);
    expect(row).toMatchObject({ IsRevoked: false, PublicKey: device.key.publicKey, RecoveryPublicKey: device.recovery.publicKey });
    expect(row.BoundAt).not.toBeNull();
    const [user] = await ctx.sql`select "PinHash", "PinSetAt" from "Users" where "Id" = ${leaderId}`;
    expect(await verifyPassword(user.PinHash as string, TEST_PIN)).toBe(true);
    const [push] = await ctx.sql`select count(*)::int as n from "PushTokens" where "UserDeviceId" = ${row.Id} and not "IsRevoked"`;
    expect(push.n).toBe(1);

    const again = await login(testDevice());
    expect(again.body.pinSet).toBe(true);
    expect(again.body.boundDevices).toEqual([
      { id: String(row.Id), deviceName: 'Pixel 8', platform: 1, boundAt: (row.BoundAt as Date).toISOString() },
    ]);
  });

  it('binding a second device notifies the first one', async () => {
    const first = await mobileSignIn(http, leader, PASSWORD);
    const second = await mobileSignIn(http, leader, PASSWORD);

    const [notice] = await ctx.sql`select "NotificationType", "Data" from "Notifications" where "UserId" = ${leaderId} order by "Id" desc limit 1`;
    expect(notice).toMatchObject({ NotificationType: 2, Data: { event: 'device-bound', deviceId: second.body.device.id } });
    expect(first.status).toBe(200);
  });

  it('third device answers 409 DEVICE_LIMIT_REACHED, then replaceDeviceId revokes the chosen one', async () => {
    const first = await mobileSignIn(http, leader, PASSWORD);
    await mobileSignIn(http, leader, PASSWORD);
    const third = testDevice();
    const ticket = (await login(third)).body.bindingTicket as string;

    const refused = await bindDevice(http, ticket, third);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('DEVICE_LIMIT_REACHED');
    expect(refused.body.details.devices).toHaveLength(2);

    const disconnect = vi.spyOn(ctx.app.get(RealtimeGateway), 'revokeDeviceSessions');
    const replaced = await bindDevice(http, ticket, third, { replaceDeviceId: first.body.device.id });
    expect(replaced.status).toBe(200);
    const [old] = await ctx.sql`select "IsRevoked", "BoundAt", "PublicKey" from "UserDevices" where "Id" = ${first.body.device.id}`;
    expect(old).toMatchObject({ IsRevoked: true, BoundAt: null, PublicKey: null });
    expect((await http.post('/api/auth/refresh').set('x-refresh-token', first.body.refreshToken)).status).toBe(401);
    expect(disconnect).toHaveBeenCalledWith(BigInt(first.body.device.id), expect.objectContaining({ scope: 'device' }));
  });

  it('replaceDeviceId of a device that is not one of mine answers 404', async () => {
    await mobileSignIn(http, leader, PASSWORD);
    await mobileSignIn(http, leader, PASSWORD);
    const third = testDevice();
    const ticket = (await login(third)).body.bindingTicket as string;

    const r = await bindDevice(http, ticket, third, { replaceDeviceId: '999999999' });
    expect(r.status).toBe(404);
    expect(r.body.code).toBe('USER_DEVICE_NOT_FOUND');
  });

  it('weak pin answers PIN_TOO_WEAK', async () => {
    const device = testDevice();
    const r = await bindDevice(http, (await login(device)).body.bindingTicket, device, { pin: '123456' });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('PIN_TOO_WEAK');
  });

  it('pin that is not six digits answers VALIDATION_FAILED', async () => {
    const device = testDevice();
    const r = await bindDevice(http, (await login(device)).body.bindingTicket, device, { pin: '25814a' });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('VALIDATION_FAILED');
  });

  it('a key that is not P-256 answers VALIDATION_FAILED', async () => {
    const device = testDevice();
    const r = await bindDevice(http, (await login(device)).body.bindingTicket, device, { publicKey: 'AAAA' });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('VALIDATION_FAILED');
  });

  it('rejects reuse of a device key as the recovery key', async () => {
    const device = testDevice();
    const r = await bindDevice(http, (await login(device)).body.bindingTicket, device, { recoveryPublicKey: device.key.publicKey });
    expect([r.status, r.body.code]).toEqual([400, 'VALIDATION_FAILED']);
  });

  it('explicitly replaces a lost phone even if only one device was previously bound', async () => {
    const old = await mobileSignIn(http, leader, PASSWORD);
    const next = testDevice();
    const ticket = await login(next);
    expect(ticket.body.boundDevices).toHaveLength(1);
    const r = await bindDevice(http, ticket.body.bindingTicket, next, { replaceDeviceId: old.body.device.id });
    expect(r.status).toBe(200);
    expect((await http.get('/api/auth/devices').set('Authorization', `Bearer ${old.body.accessToken}`)).body.code).toBe('DEVICE_REVOKED');
  });

  it('a login ticket binds only once', async () => {
    const device = testDevice();
    const ticket = (await login(device)).body.bindingTicket as string;
    expect((await bindDevice(http, ticket, device)).status).toBe(200);

    const replay = await bindDevice(http, ticket, device);
    expect(replay.status).toBe(401);
    expect(replay.body.code).toBe('BINDING_TICKET_INVALID');
  });

  it('a ticket issued before reset-access is refused', async () => {
    const device = testDevice();
    const ticket = (await login(device)).body.bindingTicket as string;
    try {
      expect((await http.post(`/api/users/${leaderId}/reset-access`).set('Authorization', `Bearer ${adminToken}`)).status).toBe(200);

      const r = await bindDevice(http, ticket, device, { newPassword: 'Taken-Over-1' });
      expect(r.status).toBe(401);
      expect(r.body.code).toBe('BINDING_TICKET_INVALID');
      const [user] = await ctx.sql`select "PasswordHash", "PinHash" from "Users" where "Id" = ${leaderId}`;
      expect(user).toEqual({ PasswordHash: null, PinHash: null });
    } finally {
      await ctx.sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)} where "Id" = ${leaderId}`;
    }
  });

  it('a ticket issued before a password change is refused', async () => {
    const device = testDevice();
    const ticket = (await login(device)).body.bindingTicket as string;
    try {
      await ctx.sql`update "Users" set "PasswordHash" = ${await hashPassword('Changed-Pass-9')} where "Id" = ${leaderId}`;
      const r = await bindDevice(http, ticket, device);
      expect(r.status).toBe(401);
      expect(r.body.code).toBe('BINDING_TICKET_INVALID');
    } finally {
      await ctx.sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)} where "Id" = ${leaderId}`;
    }
  });

  it('expired ticket answers BINDING_TICKET_INVALID', async () => {
    const device = testDevice();
    const r = await bindDevice(http, await ticketFor(device, 'login', new Date(Date.now() - 601_000)), device);
    expect(r.status).toBe(401);
    expect(r.body.code).toBe('BINDING_TICKET_INVALID');
  });

  it('activation ticket without newPassword answers VALIDATION_FAILED', async () => {
    await ctx.sql`update "Users" set "PasswordHash" = null where "Id" = ${leaderId}`;
    try {
      const device = testDevice();
      const r = await bindDevice(http, await ticketFor(device, 'activation'), device);
      expect(r.status).toBe(400);
      expect(r.body.code).toBe('VALIDATION_FAILED');
    } finally {
      await ctx.sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)} where "Id" = ${leaderId}`;
    }
  });

  it('activation ticket with newPassword sets the password and binds', async () => {
    await ctx.sql`update "Users" set "PasswordHash" = null where "Id" = ${leaderId}`;
    try {
      const device = testDevice();
      const r = await bindDevice(http, await ticketFor(device, 'activation'), device, { newPassword: 'My-Own-Pass-1' });
      expect(r.status).toBe(200);
      expect((await http.post('/api/auth/login').send({ username: leader, password: 'My-Own-Pass-1' })).status).toBe(200);

      const replay = await bindDevice(http, await ticketFor(device, 'activation'), device, { newPassword: 'Another-Pass-2' });
      expect(replay.status).toBe(401);
      expect(replay.body.code).toBe('BINDING_TICKET_INVALID');
    } finally {
      await ctx.sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)} where "Id" = ${leaderId}`;
    }
  });

  it('logout of a bound device keeps the binding and push token', async () => {
    const token = `t5b-push-${randomBytes(8).toString('hex')}`;
    const session = await mobileSignIn(http, leader, PASSWORD, testDevice(), { pushToken: token });

    expect((await http.post('/api/auth/logout').set('x-refresh-token', session.body.refreshToken)).status).toBe(204);

    const [dev] = await ctx.sql`select "IsRevoked", "BoundAt" from "UserDevices" where "Id" = ${session.body.device.id}`;
    expect(dev.IsRevoked).toBe(false);
    expect(dev.BoundAt).not.toBeNull();
    const [push] = await ctx.sql`select "IsRevoked" from "PushTokens" where "Token" = ${token}`;
    expect(push.IsRevoked).toBe(false);
    expect((await http.post('/api/auth/refresh').set('x-refresh-token', session.body.refreshToken)).status).toBe(401);
  });

  it('unbinding a device cuts its socket and clears its keys', async () => {
    const session = await mobileSignIn(http, leader, PASSWORD);
    const disconnect = vi.spyOn(ctx.app.get(RealtimeGateway), 'revokeDeviceSessions');

    const r = await http.delete(`/api/auth/devices/${session.body.device.id}`).set('Authorization', `Bearer ${session.body.accessToken}`);

    expect(r.status).toBe(200);
    expect(disconnect).toHaveBeenCalledWith(BigInt(session.body.device.id), expect.objectContaining({ scope: 'device' }));
    const [dev] = await ctx.sql`select "IsRevoked", "BoundAt", "PublicKey", "RecoveryPublicKey" from "UserDevices" where "Id" = ${session.body.device.id}`;
    expect(dev).toEqual({ IsRevoked: true, BoundAt: null, PublicKey: null, RecoveryPublicKey: null });
  });

  it('GET /auth/devices shows boundAt and pinLocked', async () => {
    const session = await mobileSignIn(http, leader, PASSWORD);
    const other = await mobileSignIn(http, leader, PASSWORD);
    await ctx.sql`update "UserDevices" set "PinLockedAt" = now() where "Id" = ${session.body.device.id}`;

    const r = await http.get('/api/auth/devices').set('Authorization', `Bearer ${other.body.accessToken}`);

    expect(r.status).toBe(200);
    const device = r.body.data.find((device: { id: string }) => device.id === session.body.device.id);
    expect(device).toMatchObject({ id: session.body.device.id, pinLocked: true });
    expect(typeof device.boundAt).toBe('string');
  });

  it('suspending the user unbinds every device', async () => {
    await mobileSignIn(http, leader, PASSWORD);
    await mobileSignIn(http, leader, PASSWORD);

    const r = await http
      .patch(`/api/users/${leaderId}/access`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ enabled: false });

    expect(r.status).toBe(200);
    const rows = await ctx.sql`select "BoundAt", "PublicKey" from "UserDevices" where "UserId" = ${leaderId}`;
    expect(rows).toHaveLength(2);
    expect(rows.every((d) => d.BoundAt === null && d.PublicKey === null)).toBe(true);
  });
});
