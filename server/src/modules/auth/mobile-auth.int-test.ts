import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyAccessToken } from '../../common/auth/access-token';
import { hashPassword } from '../../common/auth/password';
import { Users } from '../../db/schema';
import {
  accountLock,
  bootHttpContext,
  createTestUsers,
  dropTestUsers,
  queuedBehind,
  withOneFreeConnection,
  type HttpContext,
} from '../../test/int-helpers';
import { mobileSignIn, testDevice, type TestDevice } from '../../test/mobile-session';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { UsersService } from '../users/users.service';

const PREFIX = 't5a_';
const PASSWORD = 'Test@12345';
const leader = `${PREFIX}leader`;
const operator = `${PREFIX}operator`;
const HOUR = 3600 * 1000;

let ctx: HttpContext;
let http: ReturnType<typeof supertest>;
let leaderId: bigint;

const device = (installationId: string = randomUUID()) => ({ installationId, platform: 1, deviceName: 'Pixel 8' });
const rawLogin = (username: string, body: object = device(), password = PASSWORD) =>
  http.post('/api/auth/login').send({ username, password, device: body });
const mobileLogin = (username: string, bound: TestDevice = testDevice()) => mobileSignIn(http, username, PASSWORD, bound);
const refreshHeader = (token: string) => http.post('/api/auth/refresh').set('x-refresh-token', token);
const cookieOf = (res: supertest.Response) =>
  ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('refresh_token='));
const tokenRow = (raw: string) =>
  ctx.sql`select "RevokedAt", "UserDeviceId", "ExpiresAt", "CreatedAt" from "RefreshTokens"
          where "TokenHash" = encode(sha256(convert_to(${raw}, 'UTF8')), 'hex')`.then(([r]) => r);
const setRole = (code: string) =>
  ctx.sql`update "Users" set "RoleId" = (select "Id" from "Roles" where "Code" = ${code}) where "Id" = ${leaderId}`;

beforeAll(async () => {
  ctx = await bootHttpContext();
  http = supertest(ctx.app.getHttpServer());
  const ids = await createTestUsers(
    ctx.sql,
    [
      { username: leader, role: 'TEAM_LEADER' },
      { username: operator, role: 'OPERATOR' },
    ],
    await hashPassword(PASSWORD),
  );
  leaderId = ids.get(leader)!;
});

beforeEach(async () => {
  await ctx.sql`delete from "PushTokens" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "RefreshTokens" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "UserDevices" where "UserId" = ${leaderId}`;
  await ctx.sql`update "Users" set "FailedLoginCount" = 0, "LockedUntil" = null where "Username" like ${PREFIX + '%'}`;
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.close();
});

describe('mobile login', () => {
  it('binding after a password login returns tokens in body and registers the device', async () => {
    const body = testDevice();
    const r = await mobileLogin(leader, body);

    expect(r.status).toBe(200);
    expect(typeof r.body.refreshToken).toBe('string');
    expect(r.body.device.installationId).toBe(body.installationId);
    expect(r.body.user.username).toBe(leader);
    expect(cookieOf(r)).toBeUndefined();

    const devices = await ctx.sql`select "Id", "Platform", "DeviceName", "IsRevoked", "LastSeenAt" from "UserDevices" where "UserId" = ${leaderId}`;
    expect(devices).toHaveLength(1);
    expect(devices[0]).toMatchObject({ Platform: 1, DeviceName: 'Pixel 8', IsRevoked: false });
    expect(devices[0].LastSeenAt).not.toBeNull();
    expect(r.body.device.id).toBe(String(devices[0].Id));

    const row = await tokenRow(r.body.refreshToken);
    expect(row.UserDeviceId).toBe(devices[0].Id);
    const ttl = (row.ExpiresAt as Date).getTime() - (row.CreatedAt as Date).getTime();
    expect(Math.abs(ttl - 720 * HOUR)).toBeLessThan(60_000);
  });

  it('access token carries did', async () => {
    const r = await mobileLogin(leader);
    expect((await verifyAccessToken(r.body.accessToken))?.did).toBe(r.body.device.id);
  });

  it('non team leader cannot log in from the app', async () => {
    const r = await rawLogin(operator);
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('MOBILE_ROLE_NOT_ALLOWED');
    const [count] = await ctx.sql`
      select count(*)::int as n from "UserDevices" d join "Users" u on u."Id" = d."UserId" where u."Username" = ${operator}`;
    expect(count.n).toBe(0);
  });

  it('wrong password with device still counts toward lockout', async () => {
    const codes: string[] = [];
    for (let i = 0; i < 3; i++) codes.push((await rawLogin(leader, device(), 'wrong-password')).body.code);
    expect(codes).toEqual(['INVALID_CREDENTIALS', 'INVALID_CREDENTIALS', 'ACCOUNT_LOCKED_TEMPORARY']);
  });

  it('gives no binding ticket when the password changes while it is being checked', async () => {
    const newHash = await hashPassword('New-Password-1');
    try {
      const [late] = await queuedBehind(ctx, accountLock(leaderId), [() => rawLogin(leader)], (tx) =>
        tx.update(Users).set({ PasswordHash: newHash }).where(eq(Users.Id, leaderId)),
      );
      expect([late.status, late.body.code]).toEqual([401, 'INVALID_CREDENTIALS']);
    } finally {
      await ctx.sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)} where "Id" = ${leaderId}`;
    }
  });

  it('sign-in needs only one free database connection', async () => {
    const r = await withOneFreeConnection(ctx, () => rawLogin(leader).timeout(5_000));

    expect(r.status).toBe(200);
  });

  it('invalid device payload is 400', async () => {
    const r = await rawLogin(leader, { installationId: 'not-a-uuid', platform: 3, deviceName: 'x' });
    expect(r.status).toBe(400);
  });

  it('binding again on a revoked device re-enables it and keeps the name when none is sent', async () => {
    const body = testDevice();
    await mobileLogin(leader, body);
    await ctx.sql`update "UserDevices" set "IsRevoked" = true where "UserId" = ${leaderId}`;

    const again = await mobileLogin(leader, { ...testDevice({ installationId: body.installationId, platform: 2 }), deviceName: undefined });
    expect(again.status).toBe(200);
    const [row] = await ctx.sql`select "IsRevoked", "Platform", "DeviceName" from "UserDevices" where "UserId" = ${leaderId}`;
    expect(row).toMatchObject({ IsRevoked: false, Platform: 2, DeviceName: 'Pixel 8' });
  });
});

describe('mobile refresh', () => {
  it('refresh with x-refresh-token rotates in body', async () => {
    const login = await mobileLogin(leader);
    const r = await refreshHeader(login.body.refreshToken);

    expect(r.status).toBe(200);
    expect(r.body.refreshToken).not.toBe(login.body.refreshToken);
    expect(cookieOf(r)).toBeUndefined();
    expect((await verifyAccessToken(r.body.accessToken))?.did).toBe(login.body.device.id);
    expect(String((await tokenRow(r.body.refreshToken)).UserDeviceId)).toBe(login.body.device.id);
  });

  it('reusing a mobile token after the grace window revokes every session', async () => {
    const login = await mobileLogin(leader);
    const next = await refreshHeader(login.body.refreshToken);
    await ctx.sql`update "RefreshTokens" set "ReplacedAt" = now() - interval '11 seconds', "RevokedAt" = now() - interval '11 seconds'
                  where "ReplacedAt" is not null and "UserId" = ${leaderId}`;

    expect((await refreshHeader(login.body.refreshToken)).body.code).toBe('REFRESH_INVALID');
    expect((await refreshHeader(next.body.refreshToken)).status).toBe(401);
  });

  it('a refresh and a cut of every session both finish, and the cut ends the refreshed session', async () => {
    const session = await mobileLogin(leader);

    const [refreshed, cut] = await queuedBehind<{ status?: number; revokedSessions?: number }>(ctx, accountLock(leaderId), [
      () => refreshHeader(session.body.refreshToken),
      () => ctx.app.get(UsersService).cutAllSessions(leaderId, 'test'),
    ]);

    expect([refreshed.status, cut.revokedSessions]).toEqual([200, 1]);
  });

  it('refresh with body refreshToken works', async () => {
    const login = await mobileLogin(leader);
    const r = await http.post('/api/auth/refresh').send({ refreshToken: login.body.refreshToken });
    expect(r.status).toBe(200);
    expect(typeof r.body.refreshToken).toBe('string');
  });

  it('header wins over cookie and the cookie session stays usable', async () => {
    const web = await http.post('/api/auth/login').send({ username: leader, password: PASSWORD });
    const cookie = cookieOf(web)!.split(';')[0];
    const mobile = await mobileLogin(leader);

    const r = await http
      .post('/api/auth/refresh')
      .set('Cookie', cookie)
      .set('x-refresh-token', mobile.body.refreshToken);
    expect(r.status).toBe(200);
    expect(cookieOf(r)).toBeUndefined();
    expect(typeof r.body.refreshToken).toBe('string');

    expect((await http.post('/api/auth/refresh').set('Cookie', cookie)).status).toBe(200);
  });

  it('revoked device cannot refresh', async () => {
    const login = await mobileLogin(leader);
    await ctx.sql`update "UserDevices" set "IsRevoked" = true where "UserId" = ${leaderId}`;

    const r = await refreshHeader(login.body.refreshToken);
    expect(r.status).toBe(401);
    expect(r.body.code).toBe('DEVICE_REVOKED');
    expect((await tokenRow(login.body.refreshToken)).RevokedAt).not.toBeNull();
  });

  it('device session of a user who is no longer a team leader is revoked on refresh', async () => {
    const login = await mobileLogin(leader);
    await setRole('OPERATOR');
    try {
      const r = await refreshHeader(login.body.refreshToken);
      expect(r.status).toBe(401);
      expect(r.body.code).toBe('DEVICE_REVOKED');
      const [dev] = await ctx.sql`select "IsRevoked" from "UserDevices" where "Id" = ${login.body.device.id}`;
      expect(dev.IsRevoked).toBe(true);
      const [open] = await ctx.sql`
        select count(*)::int as n from "RefreshTokens" where "UserDeviceId" = ${login.body.device.id} and "RevokedAt" is null`;
      expect(open.n).toBe(0);
    } finally {
      await setRole('TEAM_LEADER');
    }
  });

  it('web session of a former team leader still refreshes', async () => {
    const web = await http.post('/api/auth/login').send({ username: leader, password: PASSWORD });
    await setRole('OPERATOR');
    try {
      expect((await http.post('/api/auth/refresh').set('Cookie', cookieOf(web)!.split(';')[0])).status).toBe(200);
    } finally {
      await setRole('TEAM_LEADER');
    }
  });
});

describe('mobile logout and change-password', () => {
  it('logout of a device that is not bound revokes the token and the device push tokens', async () => {
    const login = await mobileLogin(leader);
    await ctx.sql`update "UserDevices" set "BoundAt" = null, "PublicKey" = null, "RecoveryPublicKey" = null where "UserId" = ${leaderId}`;
    await ctx.sql`
      insert into "PushTokens" ("UserId", "UserDeviceId", "Token", "Platform")
      values (${leaderId}, ${login.body.device.id}, ${`t5a-push-${randomUUID()}`}, 1)`;

    const r = await http.post('/api/auth/logout').set('x-refresh-token', login.body.refreshToken);
    expect(r.status).toBe(204);
    expect((await tokenRow(login.body.refreshToken)).RevokedAt).not.toBeNull();
    const [push] = await ctx.sql`select "IsRevoked" from "PushTokens" where "UserId" = ${leaderId}`;
    expect(push.IsRevoked).toBe(true);
    const [dev] = await ctx.sql`select "IsRevoked" from "UserDevices" where "UserId" = ${leaderId}`;
    expect(dev.IsRevoked).toBe(false);
  });

  it('logout of a device session disconnects that device socket only', async () => {
    const gateway = ctx.app.get(RealtimeGateway);
    const spy = vi.spyOn(gateway, 'revokeDeviceSessions');
    const userSpy = vi.spyOn(gateway, 'revokeUserSessions');
    const login = await mobileLogin(leader);

    await http.post('/api/auth/logout').set('x-refresh-token', login.body.refreshToken);

    expect(spy).toHaveBeenCalledWith(BigInt(login.body.device.id), {
      scope: 'device',
      userDeviceId: login.body.device.id,
      reason: 'ออกจากระบบแล้ว',
    });
    expect(userSpy).not.toHaveBeenCalled();
  });

  it('web logout does not touch device sockets', async () => {
    const spy = vi.spyOn(ctx.app.get(RealtimeGateway), 'revokeDeviceSessions');
    const r = await http.post('/api/auth/login').send({ username: leader, password: PASSWORD });
    await http.post('/api/auth/logout').set('Cookie', cookieOf(r)!);
    expect(spy).not.toHaveBeenCalled();
  });

  it('web cookie flow is unchanged', async () => {
    const r = await http.post('/api/auth/login').send({ username: leader, password: PASSWORD });
    expect(r.status).toBe(200);
    expect(cookieOf(r)).toBeDefined();
    expect(r.body.refreshToken).toBeUndefined();
    expect(r.body.device).toBeUndefined();
  });

  it('change-password in body mode keeps the current device session only', async () => {
    const current = await mobileLogin(leader);
    const other = await mobileLogin(leader);
    const revoked = vi.spyOn(ctx.app.get(RealtimeGateway), 'revokeUserSessions');

    const r = await http
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${current.body.accessToken}`)
      .set('x-refresh-token', current.body.refreshToken)
      .send({ oldPassword: PASSWORD, newPassword: 'New-Password-1' });
    try {
      expect(r.status).toBe(204);
      expect((await tokenRow(current.body.refreshToken)).RevokedAt).toBeNull();
      expect((await tokenRow(other.body.refreshToken)).RevokedAt).not.toBeNull();
      expect(revoked).not.toHaveBeenCalled();
    } finally {
      revoked.mockRestore();
      await ctx.sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)} where "Id" = ${leaderId}`;
    }
  });
});
