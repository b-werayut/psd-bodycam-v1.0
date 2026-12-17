import supertest from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { hashPassword } from './password';
import { bearerFor, bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../test/int-helpers';
import { mobileSignIn, testDevice } from '../../test/mobile-session';

const PREFIX = 'tdsa_';
const PASSWORD = 'Test@12345';
const leader = `${PREFIX}leader`;
const admin = `${PREFIX}admin`;

type Session = { accessToken: string; refreshToken: string; device: { id: string } };

let ctx: HttpContext;
let http: ReturnType<typeof supertest>;
let passwordHash: string;
let leaderId: bigint;
let adminToken: string;
let a: Session;
let b: Session;

const mobileLogin = async (deviceName: string): Promise<Session> => {
  const r = await mobileSignIn(http, leader, PASSWORD, testDevice({ deviceName }));
  if (r.status !== 200) throw new Error(`mobile login failed: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body as Session;
};
const bearer = (s: Session) => `Bearer ${s.accessToken}`;
const me = (token: string) => http.get('/api/auth/me').set('Authorization', token);

beforeAll(async () => {
  ctx = await bootHttpContext();
  http = supertest(ctx.app.getHttpServer());
  passwordHash = await hashPassword(PASSWORD);
  const ids = await createTestUsers(
    ctx.sql,
    [
      { username: leader, role: 'TEAM_LEADER' },
      { username: admin, role: 'ADMIN' },
    ],
    passwordHash,
  );
  leaderId = ids.get(leader)!;
  adminToken = await bearerFor(http, admin, PASSWORD);
});

beforeEach(async () => {
  await ctx.sql`update "Users" set "PasswordHash" = ${passwordHash}, "Status" = 1, "PinHash" = null, "PinSetAt" = null where "Id" = ${leaderId}`;
  await ctx.sql`delete from "PushTokens" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "RefreshTokens" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "UserDevices" where "UserId" = ${leaderId}`;
  a = await mobileLogin('Phone A');
  b = await mobileLogin('Phone B');
});

afterAll(async () => {
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.close();
});

it('a bound device token passes and a web token of the same leader is never checked against a device', async () => {
  const web = await bearerFor(http, leader, PASSWORD);
  expect((await me(bearer(a))).status).toBe(200);
  await ctx.sql`update "UserDevices" set "IsRevoked" = true where "UserId" = ${leaderId}`;
  expect((await me(web)).status).toBe(200);
});

it('a revoked device gets 401 DEVICE_REVOKED on any route while the other device keeps working', async () => {
  expect((await http.delete(`/api/auth/devices/${a.device.id}`).set('Authorization', bearer(b))).status).toBe(200);

  const r = await me(bearer(a));
  expect([r.status, r.body.code]).toEqual([401, 'DEVICE_REVOKED']);
  const mobile = await http.get('/api/mobile/me').set('Authorization', bearer(a));
  expect([mobile.status, mobile.body.code]).toEqual([401, 'DEVICE_REVOKED']);
  expect((await me(bearer(b))).status).toBe(200);
});

it('reset-access unbinds every device without revoking them and still blocks the old tokens', async () => {
  expect((await http.post(`/api/users/${leaderId}/reset-access`).set('Authorization', adminToken)).status).toBe(200);

  const [row] = await ctx.sql`select bool_or("IsRevoked") as "anyRevoked" from "UserDevices" where "UserId" = ${leaderId}`;
  expect(row.anyRevoked).toBe(false);
  expect((await me(bearer(a))).body.code).toBe('DEVICE_REVOKED');
  expect((await me(bearer(b))).body.code).toBe('DEVICE_REVOKED');
});

it('a suspended account blocks its device tokens at once', async () => {
  await ctx.sql`update "Users" set "Status" = 2 where "Id" = ${leaderId}`;
  const r = await me(bearer(a));
  expect([r.status, r.body.code]).toEqual([401, 'DEVICE_REVOKED']);
});

it('a deleted account blocks its device tokens at once', async () => {
  await ctx.sql`update "Users" set "IsDeleted" = true where "Id" = ${leaderId}`;
  try {
    expect((await me(bearer(a))).body.code).toBe('DEVICE_REVOKED');
  } finally {
    await ctx.sql`update "Users" set "IsDeleted" = false where "Id" = ${leaderId}`;
  }
});

it('a device token whose device belongs to another account is refused', async () => {
  await ctx.sql`update "UserDevices" set "UserId" = (select "Id" from "Users" where "Username" = ${admin}) where "Id" = ${a.device.id}`;
  try {
    expect((await me(bearer(a))).body.code).toBe('DEVICE_REVOKED');
  } finally {
    await ctx.sql`update "UserDevices" set "UserId" = ${leaderId} where "Id" = ${a.device.id}`;
  }
});

it('refresh of a bound device whose account is suspended answers DEVICE_REVOKED like every other device check', async () => {
  await ctx.sql`update "Users" set "Status" = 2 where "Id" = ${leaderId}`;

  const r = await http.post('/api/auth/refresh').set('x-refresh-token', a.refreshToken);

  expect([r.status, r.body.code]).toEqual([401, 'DEVICE_REVOKED']);
  const live = await ctx.sql`select 1 from "RefreshTokens" where "UserDeviceId" = ${a.device.id} and "RevokedAt" is null`;
  expect(live).toHaveLength(0);
});

it('refresh of a device that is not revoked but has no binding is refused and the refresh token is cut', async () => {
  await ctx.sql`update "UserDevices" set "BoundAt" = null, "PublicKey" = null, "RecoveryPublicKey" = null, "LastNonce" = null where "Id" = ${a.device.id}`;

  const r = await http.post('/api/auth/refresh').set('x-refresh-token', a.refreshToken);
  expect([r.status, r.body.code]).toEqual([401, 'DEVICE_REVOKED']);
  const live = await ctx.sql`select 1 from "RefreshTokens" where "UserDeviceId" = ${a.device.id} and "RevokedAt" is null`;
  expect(live).toHaveLength(0);
  expect((await http.post('/api/auth/refresh').set('x-refresh-token', b.refreshToken)).status).toBe(200);
});
