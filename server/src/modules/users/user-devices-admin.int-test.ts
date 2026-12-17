import supertest from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import { bearerFor, bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../test/int-helpers';
import { mobileSignIn, testDevice } from '../../test/mobile-session';
import { RealtimeGateway } from '../realtime/realtime.gateway';

const PREFIX = 'tuda_';
const PASSWORD = 'Test@12345';
const leader = `${PREFIX}leader`;
const otherLeader = `${PREFIX}leader2`;

type Session = { accessToken: string; device: { id: string } };

let ctx: HttpContext;
let http: ReturnType<typeof supertest>;
let ids: Map<string, bigint>;
let leaderId: bigint;
let admin: string;
let operator: string;
let superAdmin: string;
let a: Session;
let b: Session;
let foreign: Session;

const mobileLogin = async (username: string, deviceName: string): Promise<Session> => {
  const r = await mobileSignIn(http, username, PASSWORD, testDevice({ deviceName }));
  if (r.status !== 200) throw new Error(`mobile login failed: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body as Session;
};
const devicesOf = (userId: bigint, auth = admin) => http.get(`/api/users/${userId}/devices`).set('Authorization', auth);
const revoke = (userId: bigint, deviceId: string, auth = admin) =>
  http.delete(`/api/users/${userId}/devices/${deviceId}`).set('Authorization', auth);

beforeAll(async () => {
  ctx = await bootHttpContext();
  http = supertest(ctx.app.getHttpServer());
  ids = await createTestUsers(
    ctx.sql,
    [
      { username: leader, role: 'TEAM_LEADER' },
      { username: otherLeader, role: 'TEAM_LEADER' },
      { username: `${PREFIX}admin`, role: 'ADMIN' },
      { username: `${PREFIX}operator`, role: 'OPERATOR' },
      { username: `${PREFIX}super`, role: 'SUPER_ADMIN' },
    ],
    await hashPassword(PASSWORD),
  );
  leaderId = ids.get(leader)!;
  admin = await bearerFor(http, `${PREFIX}admin`, PASSWORD);
  operator = await bearerFor(http, `${PREFIX}operator`, PASSWORD);
  superAdmin = await bearerFor(http, `${PREFIX}super`, PASSWORD);
});

beforeEach(async () => {
  vi.restoreAllMocks();
  for (const id of [leaderId, ids.get(otherLeader)!]) {
    await ctx.sql`delete from "PushTokens" where "UserId" = ${id}`;
    await ctx.sql`delete from "RefreshTokens" where "UserId" = ${id}`;
    await ctx.sql`delete from "UserDevices" where "UserId" = ${id}`;
  }
  a = await mobileLogin(leader, 'Phone A');
  b = await mobileLogin(leader, 'Phone B');
  foreign = await mobileLogin(otherLeader, 'Phone C');
});

afterAll(async () => {
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.close();
});

it('lists only the bound devices of the account, newest binding first', async () => {
  await ctx.sql`update "UserDevices" set "BoundAt" = now() - interval '1 day' where "Id" = ${a.device.id}`;
  const third = await ctx.sql`
    insert into "UserDevices" ("UserId", "InstallationId", "Platform", "IsRevoked")
    values (${leaderId}, ${`${PREFIX}not-bound`}, 2, false) returning "Id"`;

  const r = await devicesOf(leaderId);

  expect(r.status).toBe(200);
  expect(r.body.data.map((d: { id: string }) => d.id)).toEqual([b.device.id, a.device.id]);
  expect(r.body.data.map((d: { id: string }) => d.id)).not.toContain(String(third[0].Id));
  expect(r.body.data[0]).toMatchObject({ deviceName: 'Phone B', platform: 1, pushEnabled: true, pinLocked: false });
});

it('revokes one device, audits it and disconnects only that device', async () => {
  const disconnect = vi.spyOn(ctx.app.get(RealtimeGateway), 'revokeDeviceSessions');
  const [{ last }] = await ctx.sql`select coalesce(max("Id"), 0) as last from "AuditLogs"`;

  const r = await revoke(leaderId, a.device.id);

  expect(r.status).toBe(200);
  expect(r.body).toEqual({ id: a.device.id, revoked: true, revokedSessions: 1, revokedPushTokens: 0 });
  expect(disconnect).toHaveBeenCalledWith(BigInt(a.device.id), {
    scope: 'device',
    userDeviceId: a.device.id,
    reason: 'ผู้ดูแลยกเลิกเครื่องนี้แล้ว',
  });
  expect(disconnect).toHaveBeenCalledTimes(1);
  expect((await http.get('/api/auth/me').set('Authorization', `Bearer ${b.accessToken}`)).status).toBe(200);
  expect((await http.get('/api/auth/me').set('Authorization', `Bearer ${a.accessToken}`)).body.code).toBe('DEVICE_REVOKED');
  expect((await devicesOf(leaderId)).body.data.map((d: { id: string }) => d.id)).toEqual([b.device.id]);
  await vi.waitFor(async () => {
    const rows = await ctx.sql`
      select "ResourceType", "ResourceId" from "AuditLogs"
      where "Id" > ${last} and "ActorUsername" = ${`${PREFIX}admin`} and "Action" = 'REVOKE_USER_DEVICE'`;
    expect(rows.map((row) => [row.ResourceType, String(row.ResourceId)])).toEqual([['UserDevices', a.device.id]]);
  });
});

it('a second revoke of the same device is 404, sends nothing and audits the failure against the device', async () => {
  expect((await revoke(leaderId, a.device.id)).status).toBe(200);
  const disconnect = vi.spyOn(ctx.app.get(RealtimeGateway), 'revokeDeviceSessions');
  const [{ last }] = await ctx.sql`select coalesce(max("Id"), 0) as last from "AuditLogs"`;

  const again = await revoke(leaderId, a.device.id);

  expect([again.status, again.body.code]).toEqual([404, 'USER_DEVICE_NOT_FOUND']);
  expect(disconnect).not.toHaveBeenCalled();
  await vi.waitFor(async () => {
    const rows = await ctx.sql`
      select "ResourceType", "ResourceId" from "AuditLogs"
      where "Id" > ${last} and "ActorUsername" = ${`${PREFIX}admin`} and "Action" = 'REVOKE_USER_DEVICE' and "Result" = 2`;
    expect(rows.map((row) => [row.ResourceType, String(row.ResourceId)])).toEqual([['UserDevices', a.device.id]]);
  });
});

it('two admins revoking at once: one wins, the other gets 404, and the phone is told once', async () => {
  const disconnect = vi.spyOn(ctx.app.get(RealtimeGateway), 'revokeDeviceSessions');

  const results = await Promise.all([revoke(leaderId, a.device.id), revoke(leaderId, a.device.id, superAdmin)]);

  expect(results.map((r) => r.status).sort()).toEqual([200, 404]);
  expect(disconnect).toHaveBeenCalledTimes(1);
});

it('an unbound device that was never revoked is 404 too', async () => {
  await ctx.sql`update "UserDevices" set "BoundAt" = null, "PublicKey" = null, "RecoveryPublicKey" = null, "LastNonce" = null where "Id" = ${a.device.id}`;
  expect((await revoke(leaderId, a.device.id)).body.code).toBe('USER_DEVICE_NOT_FOUND');
});

it('refuses a device of another account, a non TEAM_LEADER account, a hidden account and callers without users:manage', async () => {
  expect((await revoke(leaderId, foreign.device.id)).body.code).toBe('USER_DEVICE_NOT_FOUND');
  expect((await devicesOf(ids.get(`${PREFIX}operator`)!)).body.code).toBe('MOBILE_ACCESS_NOT_APPLICABLE');
  expect((await revoke(ids.get(`${PREFIX}operator`)!, a.device.id)).body.code).toBe('MOBILE_ACCESS_NOT_APPLICABLE');
  const hidden = await devicesOf(ids.get(`${PREFIX}super`)!);
  expect([hidden.status, hidden.body.code]).toEqual([404, 'NOT_FOUND']);
  expect((await devicesOf(leaderId, operator)).status).toBe(403);
  expect((await revoke(leaderId, a.device.id, operator)).status).toBe(403);
  expect((await revoke(leaderId, 'abc')).body.code).toBe('VALIDATION_FAILED');
});

it('offers manage-devices on TEAM_LEADER rows to users:manage holders', async () => {
  const r = await http.get(`/api/users/${leaderId}`).set('Authorization', admin);
  expect(r.body.availableActions).toContain('manage-devices');
});
