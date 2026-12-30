import { Controller, Get } from '@nestjs/common';
import { and, eq, isNull, sql as drizzleSql } from 'drizzle-orm';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditWriterService } from '../../common/audit/audit-writer.service';
import { signAccessToken, verifyAccessToken } from '../../common/auth/access-token';
import { hashPassword, verifyPassword } from '../../common/auth/password';
import { LoginOnly } from '../../common/auth/login-only.decorator';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { RefreshTokens, Users } from '../../db/schema';
import {
  accountLock,
  bootHttpContext,
  queuedBehind,
  withOneFreeConnection,
  type HttpContext,
  type TestSql,
} from '../../test/int-helpers';
import { deviceBody, testDevice } from '../../test/mobile-session';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

vi.mock('../../common/auth/password', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../common/auth/password')>();
  return { ...original, verifyPassword: vi.fn(original.verifyPassword) };
});

@Controller('guard-test')
class GuardTestController {
  @Get('audit')
  @RequirePermission('audit:view')
  audit() {
    return { ok: true };
  }

  @Get('login-only')
  @LoginOnly()
  loginOnly() {
    return { ok: true };
  }

  @Get('bare')
  bare() {
    return { ok: true };
  }
}

const PASSWORD = 'Test@12345';
const USERS = [
  ['t4a_admin', 'SUPER_ADMIN', 1],
  ['t4a_company', 'ADMIN', 1],
  ['t4a_operator', 'OPERATOR', 1],
  ['t4a_viewer', 'VIEWER', 1],
  ['t4a_disabled', 'VIEWER', 2],
  ['t4a_locker', 'VIEWER', 1],
  ['t4a_invited', 'VIEWER', 1],
] as const;
const USERNAMES = USERS.map(([u]) => u);

let ctx: HttpContext;
let sql: TestSql;
let http: ReturnType<typeof supertest>;

const login = (username: string, password = PASSWORD) =>
  http.post('/api/auth/login').send({ username, password });

const changePassword = (accessToken: string, oldPassword: string, newPassword = 'New-Password-1') =>
  http.post('/api/auth/change-password').set('Authorization', `Bearer ${accessToken}`).send({ oldPassword, newPassword });

const hashingCost = (hash: string) => hash.split('$').slice(0, 4).join('$');

const refreshCookieOf = (res: supertest.Response): string => {
  const header = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const cookie = header.find((c) => c.startsWith('refresh_token='));
  if (!cookie) throw new Error('no refresh_token cookie in response');
  return cookie.split(';')[0];
};

const refreshWith = (cookie: string) => http.post('/api/auth/refresh').set('Cookie', cookie);

async function auditedDuring<T>(run: () => Promise<T>) {
  const write = vi.spyOn(ctx.app.get(AuditWriterService), 'write');
  try {
    const result = await run();
    return { result, events: write.mock.calls.map(([event]) => event) };
  } finally {
    write.mockRestore();
  }
}

async function resetUsers() {
  await sql`delete from "RefreshTokens" where "UserId" in (select "Id" from "Users" where "Username" in ${sql(USERNAMES)})`;
  await sql`update "Users" set "FailedLoginCount" = 0, "LockedUntil" = null where "Username" in ${sql(USERNAMES)}`;
}

beforeAll(async () => {
  ctx = await bootHttpContext({ controllers: [GuardTestController] });
  sql = ctx.sql;
  http = supertest(ctx.app.getHttpServer());

  await sql`delete from "RefreshTokens" where "UserId" in (select "Id" from "Users" where "Username" in ${sql(USERNAMES)})`;
  await sql`delete from "Users" where "Username" in ${sql(USERNAMES)}`;
  const hash = await hashPassword(PASSWORD);
  for (const [username, role, status] of USERS) {
    await sql`
      insert into "Users" ("Username", "FirstName", "LastName", "RoleId", "PasswordHash", "Status", "Email")
      select ${username}, 'T4A', ${username}, r."Id", ${hash}, ${status}, ${username + '@example.test'}
      from "Roles" r where r."Code" = ${role}`;
  }
  await sql`update "Users" set "PasswordHash" = null where "Username" = 't4a_invited'`;
});

beforeEach(resetUsers);

afterAll(async () => {
  await sql`delete from "RefreshTokens" where "UserId" in (select "Id" from "Users" where "Username" in ${sql(USERNAMES)})`;
  await sql`delete from "Users" where "Username" in ${sql(USERNAMES)}`;
  await ctx.close();
});

describe('POST /api/auth/login', () => {
  it('logs in with a case/space-insensitive username and sets the refresh cookie', async () => {
    const r = await login(' T4A_Admin ');
    expect(r.status).toBe(200);
    expect(typeof r.body.accessToken).toBe('string');
    expect(r.body.user).toMatchObject({
      username: 't4a_admin',
      firstName: 'T4A', lastName: 't4a_admin',
      email: 't4a_admin@example.test',
      roleCode: 'SUPER_ADMIN',
      roleName: 'ผู้ดูแลระบบสูงสุด',
    });
    expect(typeof r.body.user.id).toBe('string');
    expect(r.body.user.permissions).toHaveLength(25);
    const cookie = ([] as string[]).concat(r.headers['set-cookie']).find((c) => c.startsWith('refresh_token='));
    expect(cookie).toMatch(/Path=\/api\/auth/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
  });

  it('records LastLoginAt', async () => {
    await login('t4a_viewer');
    const [row] = await sql`select "LastLoginAt" from "Users" where "Username" = 't4a_viewer'`;
    expect(row.LastLoginAt).not.toBeNull();
  });

  it('wrong password and unknown user give the same 401 INVALID_CREDENTIALS', async () => {
    const wrong = await login('t4a_viewer', 'nope');
    const unknown = await login('t4a_nobody', 'nope');
    for (const r of [wrong, unknown]) {
      expect(r.status).toBe(401);
      expect(r.body.code).toBe('INVALID_CREDENTIALS');
    }
    expect(wrong.body.message).toBe(unknown.body.message);
  });

  it.each([
    ['an unknown username', 't4a_nobody'],
    ['a wrong password', 't4a_viewer'],
    ['an account without a password', 't4a_invited'],
  ])('refuses %s only after one full password check, so the answer time does not tell them apart', async (_reason, username) => {
    vi.mocked(verifyPassword).mockClear();

    expect((await login(username, 'nope')).body.code).toBe('INVALID_CREDENTIALS');

    const costs = vi.mocked(verifyPassword).mock.calls.map(([hash]) => hashingCost(hash));
    expect(costs).toEqual([hashingCost(await hashPassword('any'))]);
  });

  it('3 wrong passwords lock the account for 15 minutes; the right password is refused while locked', async () => {
    expect((await login('t4a_locker', 'bad-1')).body.code).toBe('INVALID_CREDENTIALS');
    expect((await login('t4a_locker', 'bad-2')).body.code).toBe('INVALID_CREDENTIALS');
    const third = await login('t4a_locker', 'bad-3');
    expect(third.status).toBe(401);
    expect(third.body.code).toBe('ACCOUNT_LOCKED_TEMPORARY');
    expect(third.body.details.retryAfterMinutes).toBe(15);
    expect(third.body.message).toContain('15 นาที');

    const right = await login('t4a_locker');
    expect(right.status).toBe(401);
    expect(right.body.code).toBe('ACCOUNT_LOCKED_TEMPORARY');

    const [row] = await sql`select "FailedLoginCount", "LockedUntil" from "Users" where "Username" = 't4a_locker'`;
    expect(row.FailedLoginCount).toBe(3);
    const minutesLeft = (new Date(row.LockedUntil).getTime() - Date.now()) / 60_000;
    expect(minutesLeft).toBeGreaterThan(14);
    expect(minutesLeft).toBeLessThanOrEqual(15);
  });

  it('after the lock ends the right password works and resets the counter', async () => {
    await sql`update "Users" set "FailedLoginCount" = 3, "LockedUntil" = now() - interval '1 minute'
              where "Username" = 't4a_locker'`;
    expect((await login('t4a_locker')).status).toBe(200);
    const [row] = await sql`select "FailedLoginCount", "LockedUntil" from "Users" where "Username" = 't4a_locker'`;
    expect(row.FailedLoginCount).toBe(0);
    expect(row.LockedUntil).toBeNull();
  });

  it('a successful login resets earlier failures', async () => {
    await login('t4a_locker', 'bad');
    await login('t4a_locker', 'bad');
    expect((await login('t4a_locker')).status).toBe(200);
    expect((await login('t4a_locker', 'bad')).body.code).toBe('INVALID_CREDENTIALS');
  });

  it('20 wrong passwords at the same time are checked 3 times at most', async () => {
    const guesses = Array.from({ length: 20 }, (_, i) => `bad-${i}`);
    const { result, events } = await auditedDuring(() => Promise.all(guesses.map((guess) => login('t4a_locker', guess))));
    const reasons = events.filter(({ action }) => action === 'LOGIN_FAILED').map(({ changes }) => (changes as { reason: string }).reason);
    expect(reasons.filter((reason) => reason !== 'locked').sort()).toEqual(['wrong-password', 'wrong-password', 'wrong-password-locked']);
    expect(reasons).toHaveLength(20);
    expect(result.filter(({ body }) => body.code === 'ACCOUNT_LOCKED_TEMPORARY')).toHaveLength(18);
  });

  it('the right password never counts as a failure, not even when the account cannot sign in here', async () => {
    const device = deviceBody(testDevice());
    for (let i = 0; i < 4; i += 1) {
      expect((await login('t4a_disabled')).body.code).toBe('ACCOUNT_DISABLED');
      const app = await http.post('/api/auth/login').send({ username: 't4a_viewer', password: PASSWORD, device });
      expect(app.body.code).toBe('MOBILE_ROLE_NOT_ALLOWED');
    }
    const rows = await sql`select "FailedLoginCount", "LockedUntil" from "Users" where "Username" in ('t4a_disabled', 't4a_viewer')`;
    expect([...rows]).toEqual([{ FailedLoginCount: 0, LockedUntil: null }, { FailedLoginCount: 0, LockedUntil: null }]);
  });

  it('Status=2 cannot log in, even with the right password', async () => {
    const r = await login('t4a_disabled');
    expect(r.status).toBe(401);
    expect(r.body.code).toBe('ACCOUNT_DISABLED');
  });

  it('ADMIN never carries an SUPER_ADMIN-reserved permission, even if a row grants it', async () => {
    await sql`insert into "RolePermissions" ("RoleId", "PermissionId")
              select r."Id", p."Id" from "Roles" r, "Permissions" p
              where r."Code" = 'ADMIN' and p."Code" = 'audit:view' on conflict do nothing`;
    try {
      const r = await login('t4a_company');
      expect(r.status).toBe(200);
      expect(r.body.user.permissions).toHaveLength(22);
      expect(r.body.user.permissions).not.toContain('audit:view');
    } finally {
      await sql`delete from "RolePermissions" where "RoleId" = (select "Id" from "Roles" where "Code" = 'ADMIN')
                and "PermissionId" = (select "Id" from "Permissions" where "Code" = 'audit:view')`;
    }
  });

  it('rejects a body with missing or extra fields (400 VALIDATION_FAILED)', async () => {
    expect((await http.post('/api/auth/login').send({ username: 'x' })).body.code).toBe('VALIDATION_FAILED');
    expect((await http.post('/api/auth/login').send({ username: 'x', password: 'y', role: 'SUPER_ADMIN' })).status).toBe(400);
  });

  it('AUTH_PASSWORD_LOGIN_ENABLED=false ⇒ 403 PASSWORD_LOGIN_DISABLED', async () => {
    process.env.AUTH_PASSWORD_LOGIN_ENABLED = 'false';
    try {
      const r = await login('t4a_admin');
      expect(r.status).toBe(403);
      expect(r.body.code).toBe('PASSWORD_LOGIN_DISABLED');
    } finally {
      process.env.AUTH_PASSWORD_LOGIN_ENABLED = 'true';
    }
  });
});

describe('GET /api/auth/config and /api/auth/me', () => {
  it('config is public and reports password login + SSO settings', async () => {
    const r = await http.get('/api/auth/config');
    expect(r.status).toBe(200);
    expect(r.body.passwordLogin).toEqual({ enabled: true });
    expect(r.body.sso).toEqual({
      enabled: true,
      clientId: process.env.AZURE_AD_CLIENT_ID,
      tenantId: process.env.AZURE_AD_TENANT_ID,
      authority: `https://login.microsoftonline.com/${process.env.AZURE_AD_TENANT_ID}`,
    });
  });

  it('login and /auth/me report hasPassword for a password account', async () => {
    const signedIn = await login('t4a_operator');
    expect(signedIn.body.user.hasPassword).toBe(true);
    const me = await http.get('/api/auth/me').set('Authorization', `Bearer ${signedIn.body.accessToken}`);
    expect(me.body.hasPassword).toBe(true);
  });

  it('me returns the current user with a valid access token, 401 without', async () => {
    const { body } = await login('t4a_operator');
    const me = await http.get('/api/auth/me').set('Authorization', `Bearer ${body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body).toEqual(body.user);
    expect(me.body.permissions).toHaveLength(19);

    const anonymous = await http.get('/api/auth/me');
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.code).toBe('UNAUTHORIZED');
    expect((await http.get('/api/auth/me').set('Authorization', 'Bearer junk')).status).toBe(401);
  });

  it('me rejects an access token of an account disabled after sign-in', async () => {
    const { body } = await login('t4a_locker');
    await sql`update "Users" set "Status" = 2 where "Username" = 't4a_locker'`;
    try {
      const me = await http.get('/api/auth/me').set('Authorization', `Bearer ${body.accessToken}`);
      expect([me.status, me.body.code]).toEqual([401, 'UNAUTHORIZED']);
    } finally {
      await sql`update "Users" set "Status" = 1 where "Username" = 't4a_locker'`;
    }
  });
});

describe('refresh token rotation', () => {
  it('rotates: the new cookie works, the old one is spent', async () => {
    const a = refreshCookieOf(await login('t4a_viewer'));
    const first = await refreshWith(a);
    expect(first.status).toBe(200);
    expect(first.body.user.username).toBe('t4a_viewer');
    const b = refreshCookieOf(first);
    expect(b).not.toBe(a);
    expect((await refreshWith(b)).status).toBe(200);
  });

  it('reusing a token after the grace window revokes every session of the user', async () => {
    const a = refreshCookieOf(await login('t4a_viewer'));
    const b = refreshCookieOf(await refreshWith(a));
    await sql`update "RefreshTokens" set "ReplacedAt" = now() - interval '11 seconds', "RevokedAt" = now() - interval '11 seconds'
              where "ReplacedAt" is not null
                and "UserId" = (select "Id" from "Users" where "Username" = 't4a_viewer')`;
    const reuse = await refreshWith(a);
    expect(reuse.status).toBe(401);
    expect(reuse.body.code).toBe('REFRESH_INVALID');
    expect((await refreshWith(b)).status).toBe(401);
  });

  it('two concurrent refreshes with the same cookie keep the session alive', async () => {
    const a = refreshCookieOf(await login('t4a_viewer'));
    const [x, y] = await Promise.all([refreshWith(a), refreshWith(a)]);
    expect([x.status, y.status].sort()).toEqual([200, 401]);
    const loser = x.status === 401 ? x : y;
    const winner = x.status === 200 ? x : y;
    expect(loser.body.code).toBe('REFRESH_RACE');
    expect((await refreshWith(refreshCookieOf(winner))).status).toBe(200);
  });

  it('no cookie, unknown token or expired token ⇒ 401 REFRESH_INVALID', async () => {
    expect((await http.post('/api/auth/refresh')).body.code).toBe('REFRESH_INVALID');
    expect((await refreshWith('refresh_token=unknown')).body.code).toBe('REFRESH_INVALID');
    const a = refreshCookieOf(await login('t4a_viewer'));
    await sql`update "RefreshTokens" set "ExpiresAt" = now() - interval '1 second'
              where "UserId" = (select "Id" from "Users" where "Username" = 't4a_viewer')`;
    expect((await refreshWith(a)).body.code).toBe('REFRESH_INVALID');
  });

  it('a disabled account cannot refresh', async () => {
    const a = refreshCookieOf(await login('t4a_viewer'));
    await sql`update "Users" set "Status" = 2 where "Username" = 't4a_viewer'`;
    try {
      const r = await refreshWith(a);
      expect(r.status).toBe(401);
      expect(r.body.code).toBe('ACCOUNT_DISABLED');
    } finally {
      await sql`update "Users" set "Status" = 1 where "Username" = 't4a_viewer'`;
    }
  });
});

describe('logout and change-password', () => {
  it('logout revokes the cookie token and clears the cookie', async () => {
    const a = refreshCookieOf(await login('t4a_viewer'));
    const out = await http.post('/api/auth/logout').set('Cookie', a);
    expect(out.status).toBe(204);
    const cleared = ([] as string[]).concat(out.headers['set-cookie'] ?? []).find((c) => c.startsWith('refresh_token='));
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect((await refreshWith(a)).body.code).toBe('REFRESH_INVALID');
  });

  it('logout without a cookie is still 204', async () => {
    expect((await http.post('/api/auth/logout')).status).toBe(204);
  });

  it('writes LOGOUT once, with the name and role of the account', async () => {
    const a = refreshCookieOf(await login('t4a_viewer'));
    const logout = () => http.post('/api/auth/logout').set('Cookie', a);
    const first = await auditedDuring(logout);
    expect(first.result.status).toBe(204);
    expect(first.events).toEqual([expect.objectContaining({ action: 'LOGOUT', actorUsername: 't4a_viewer', actorRole: 'VIEWER' })]);
    const second = await auditedDuring(logout);
    expect(second.result.status).toBe(204);
    expect(second.events).toEqual([]);
  });

  it('logout with a cookie that another tab has just exchanged ends the new cookie too', async () => {
    const old = refreshCookieOf(await login('t4a_viewer'));
    const current = refreshCookieOf(await refreshWith(refreshCookieOf(await refreshWith(old))));
    expect((await http.post('/api/auth/logout').set('Cookie', old)).status).toBe(204);
    expect((await refreshWith(current)).body.code).toBe('REFRESH_INVALID');
  });

  describe('when someone else has signed in on the same browser since', () => {
    const lateLogout = async (tokenOfA: (accessToken: string) => Promise<string> | string) => {
      const a = await login('t4a_viewer');
      const cookieOfB = refreshCookieOf(await login('t4a_operator'));
      const { result, events } = await auditedDuring(async () =>
        http.post('/api/auth/logout').set('Authorization', `Bearer ${await tokenOfA(a.body.accessToken)}`).set('Cookie', cookieOfB));
      return { out: result, events, refreshOfB: await refreshWith(cookieOfB) };
    };
    const expired = async (accessToken: string) =>
      signAccessToken((await verifyAccessToken(accessToken))!, process.env, new Date(Date.now() - 86_400_000));

    it.each([
      ['a valid access token', (accessToken: string) => accessToken],
      ['an expired access token', expired],
    ])('a late logout with %s of the first person leaves the second one signed in', async (_name, tokenOfA) => {
      const { out, events, refreshOfB } = await lateLogout(tokenOfA);
      expect(out.status).toBe(204);
      expect(out.headers['set-cookie']).toBeUndefined();
      expect(events).toEqual([]);
      expect([refreshOfB.status, refreshOfB.body.user?.username]).toEqual([200, 't4a_operator']);
    });

    it('an access token this server did not sign does not protect the cookie', async () => {
      const { out, refreshOfB } = await lateLogout(async (accessToken) =>
        signAccessToken((await verifyAccessToken(accessToken))!, { JWT_ACCESS_SECRET: 'z'.repeat(40) }));
      expect(out.headers['set-cookie']).toBeDefined();
      expect(refreshOfB.body.code).toBe('REFRESH_INVALID');
    });
  });

  it('logout with a cookie of no known session still clears it', async () => {
    const a = await login('t4a_viewer');
    const { result, events } = await auditedDuring(() =>
      http.post('/api/auth/logout').set('Authorization', `Bearer ${a.body.accessToken}`).set('Cookie', refreshCookieOf(a).replace(/=[^;]+/, '=unknown')));
    expect([result.status, result.headers['set-cookie']]).toEqual([204, expect.anything()]);
    expect(events).toEqual([]);
    expect((await refreshWith(refreshCookieOf(a))).status).toBe(200);
  });

  it('an account deleted after the guard let the request in gets 401, not a password change', async () => {
    const auth = ctx.app.get(AuthService);
    const { body } = await login('t4a_viewer');
    const id = BigInt(body.user.id);
    await sql`update "Users" set "IsDeleted" = true where "Id" = ${id}`;
    try {
      await expect(auth.me(id)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
      await expect(auth.changePassword({ id, userDeviceId: null }, PASSWORD, 'Changed@12345')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    } finally {
      await sql`update "Users" set "IsDeleted" = false where "Id" = ${id}`;
    }
    expect((await login('t4a_viewer')).status).toBe(200);
  });

  it('logout with the access token of the same account ends the session and clears the cookie', async () => {
    const a = await login('t4a_viewer');
    const out = await http.post('/api/auth/logout').set('Authorization', `Bearer ${a.body.accessToken}`).set('Cookie', refreshCookieOf(a));
    expect(out.headers['set-cookie']).toBeDefined();
    expect((await refreshWith(refreshCookieOf(a))).body.code).toBe('REFRESH_INVALID');
  });

  it('change-password of an account deleted after sign-in ⇒ 401', async () => {
    const { body } = await login('t4a_locker');
    await sql`update "Users" set "IsDeleted" = true where "Username" = 't4a_locker'`;
    try {
      const r = await http
        .post('/api/auth/change-password')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .send({ oldPassword: PASSWORD, newPassword: 'New-Password-1' });
      expect([r.status, r.body.code]).toEqual([401, 'UNAUTHORIZED']);
    } finally {
      await sql`update "Users" set "IsDeleted" = false where "Username" = 't4a_locker'`;
    }
  });

  it('change-password on the web signs out every session, including the current one', async () => {
    const gateway = ctx.app.get(RealtimeGateway);
    const revoked = vi.spyOn(gateway, 'revokeUserSessions');
    const first = await login('t4a_operator');
    const currentCookie = refreshCookieOf(first);
    const otherCookie = refreshCookieOf(await login('t4a_operator'));
    const [{ Id }] = await sql`select "Id" from "Users" where "Username" = 't4a_operator'`;

    try {
      const short = await changePassword(first.body.accessToken, PASSWORD, 'short');
      expect(short.body.code).toBe('VALIDATION_FAILED');

      const ok = await http
        .post('/api/auth/change-password')
        .set('Authorization', `Bearer ${first.body.accessToken}`)
        .set('Cookie', currentCookie)
        .send({ oldPassword: PASSWORD, newPassword: 'New-Password-1' });
      expect(ok.status).toBe(204);
      const cleared = ([] as string[]).concat(ok.headers['set-cookie'] ?? []).find((c) => c.startsWith('refresh_token='));
      expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/);
      expect((await refreshWith(currentCookie)).status).toBe(401);
      expect((await refreshWith(otherCookie)).status).toBe(401);
      expect(revoked).toHaveBeenCalledWith(BigInt(Id), {
        scope: 'account',
        reason: 'เปลี่ยนรหัสผ่านแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่',
        code: 'password-changed',
      });
      expect((await login('t4a_operator', 'New-Password-1')).status).toBe(200);
      expect((await login('t4a_operator')).status).toBe(401);
    } finally {
      revoked.mockRestore();
      await sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)} where "Username" = 't4a_operator'`;
    }
  });

  it('change-password with a wrong current password ⇒ 400', async () => {
    const first = await login('t4a_operator');
    const wrong = await changePassword(first.body.accessToken, 'nope');
    expect(wrong.status).toBe(400);
    expect(wrong.body.code).toBe('INVALID_CURRENT_PASSWORD');
  });
});

describe('change-password lockout', () => {
  afterEach(async () => {
    await sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)}, "SetupCodeHash" = null,
              "SetupCodeExpiresAt" = null, "SetupCodeAttempts" = 0, "SetupCodeRequestedAt" = null where "Username" = 't4a_operator'`;
  });

  it('wrong current password counts toward the login lockout', async () => {
    const token = (await login('t4a_operator')).body.accessToken;
    expect((await changePassword(token, 'wrong-1')).body.code).toBe('INVALID_CURRENT_PASSWORD');
    expect((await changePassword(token, 'wrong-2')).body.code).toBe('INVALID_CURRENT_PASSWORD');
    const third = await changePassword(token, 'wrong-3');
    expect(third.status).toBe(423);
    expect(third.body.code).toBe('ACCOUNT_LOCKED_TEMPORARY');
    expect(third.body.details.retryAfterMinutes).toBe(15);
    const relogin = await login('t4a_operator');
    expect(relogin.status).toBe(401);
    expect(relogin.body.code).toBe('ACCOUNT_LOCKED_TEMPORARY');
  });

  it('locked account cannot change password even with the right one', async () => {
    const token = (await login('t4a_operator')).body.accessToken;
    await sql`update "Users" set "LockedUntil" = now() + interval '10 minutes' where "Username" = 't4a_operator'`;
    const r = await changePassword(token, PASSWORD);
    expect(r.status).toBe(423);
    expect(r.body.code).toBe('ACCOUNT_LOCKED_TEMPORARY');
    await sql`update "Users" set "LockedUntil" = null where "Username" = 't4a_operator'`;
    expect((await login('t4a_operator')).status).toBe(200);
  });

  it('success clears the failure count', async () => {
    const token = (await login('t4a_operator')).body.accessToken;
    await changePassword(token, 'wrong-1');
    await changePassword(token, 'wrong-2');
    expect((await changePassword(token, PASSWORD)).status).toBe(204);
    const [row] = await sql`select "FailedLoginCount", "LockedUntil" from "Users" where "Username" = 't4a_operator'`;
    expect(row.FailedLoginCount).toBe(0);
    expect(row.LockedUntil).toBeNull();
  });

  it('parallel wrong guesses queued on the row lock cannot exceed the lockout', async () => {
    const token = (await login('t4a_operator')).body.accessToken;
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      held = resolve;
    });
    const holder = sql.begin(async (tx) => {
      await tx`select "Id" from "Users" where "Username" = 't4a_operator' for update`;
      held();
      await released;
    });
    await holding;
    const waitingOnLock = async (expected: number) => {
      const deadline = Date.now() + 4_000;
      let waiting = 0;
      while (waiting < expected && Date.now() < deadline) {
        const [row] = await sql`select count(*)::int as n from pg_stat_activity
                                where wait_event_type = 'Lock' and datname = current_database()`;
        waiting = row.n;
        if (waiting < expected) await new Promise((resolve) => setTimeout(resolve, 25));
      }
      return waiting;
    };
    const guesses = ['wrong-1', 'wrong-2', 'wrong-3', 'wrong-4', PASSWORD];
    const attempts: Promise<supertest.Response>[] = [];
    let waiting = 0;
    try {
      for (const guess of guesses) {
        attempts.push(changePassword(token, guess).then((res) => res));
        waiting = await waitingOnLock(attempts.length);
      }
    } finally {
      release();
      await holder;
    }
    const results = await Promise.all(attempts);
    expect(waiting).toBe(5);
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 400)).toHaveLength(2);
    expect(statuses.filter((s) => s === 423)).toHaveLength(3);
    expect(results[4].status).toBe(423);
    const [counters] = await sql`select "FailedLoginCount", "LockedUntil" from "Users" where "Username" = 't4a_operator'`;
    expect(counters.FailedLoginCount).toBe(3);
    expect(counters.LockedUntil).not.toBeNull();
    await sql`update "Users" set "FailedLoginCount" = 0, "LockedUntil" = null where "Username" = 't4a_operator'`;
    expect((await login('t4a_operator')).status).toBe(200);
  });

  it('success clears a pending setup code and the request for one', async () => {
    await sql`update "Users" set "SetupCodeHash" = ${await hashPassword('ABCDEFGH')}, "SetupCodeExpiresAt" = now() + interval '1 hour',
              "SetupCodeRequestedAt" = now() where "Username" = 't4a_operator'`;
    const token = (await login('t4a_operator')).body.accessToken;
    expect((await changePassword(token, PASSWORD)).status).toBe(204);
    const reuse = await http
      .post('/api/auth/setup-password')
      .send({ username: 't4a_operator', setupCode: 'ABCD-EFGH', newPassword: 'Other-Password-2' });
    expect(reuse.status).toBe(400);
    expect(reuse.body.code).toBe('SETUP_CODE_INVALID');
    const [row] = await sql`select "SetupCodeHash", "SetupCodeExpiresAt", "SetupCodeRequestedAt" from "Users" where "Username" = 't4a_operator'`;
    expect(row).toEqual({ SetupCodeHash: null, SetupCodeExpiresAt: null, SetupCodeRequestedAt: null });
  });
});

it('sign-in needs only one free database connection, so many at once cannot block the whole API', async () => {
  const r = await withOneFreeConnection(ctx, () => login('t4a_viewer').timeout(5_000));

  expect(r.status).toBe(200);
});

describe('ending sessions while another request of the same account runs', () => {
  const NEW_PASSWORD = 'New-Password-1';
  const username = 't4a_operator';
  let id: bigint;

  const liveSessions = async () => {
    const [{ live }] = await sql`select count(*)::int as live from "RefreshTokens" where "UserId" = ${id} and "RevokedAt" is null`;
    return live;
  };

  beforeEach(async () => {
    [{ Id: id }] = await sql`select "Id" from "Users" where "Username" = ${username}`;
    await sql`delete from "RefreshTokens" where "UserId" = ${id}`;
  });

  afterEach(async () => {
    await sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)}, "SetupCodeHash" = null, "SetupCodeExpiresAt" = null
              where "Id" = ${id}`;
  });

  it.each([
    ['change-password', (accessToken: string) => changePassword(accessToken, PASSWORD, NEW_PASSWORD)],
    ['setup-password', () => http.post('/api/auth/setup-password').send({ username, setupCode: 'ABCD-EFGH', newPassword: NEW_PASSWORD })],
  ])('a refresh queued behind %s finds its session ended', async (_, setNewPassword) => {
    await sql`update "Users" set "SetupCodeHash" = ${await hashPassword('ABCDEFGH')}, "SetupCodeExpiresAt" = now() + interval '1 hour'
              where "Id" = ${id}`;
    const session = await login(username);

    const [changed, refreshed] = await queuedBehind(ctx, accountLock(id), [
      () => setNewPassword(session.body.accessToken),
      () => refreshWith(refreshCookieOf(session)),
    ]);

    expect([changed.status, refreshed.status, refreshed.body.code]).toEqual([204, 401, 'REFRESH_INVALID']);
  });

  it('a reused token also ends the session another refresh is creating', async () => {
    const spent = refreshCookieOf(await login(username));
    await refreshWith(spent);
    await sql`update "RefreshTokens" set "ReplacedAt" = now() - interval '11 seconds', "RevokedAt" = now() - interval '11 seconds'
              where "ReplacedAt" is not null and "UserId" = ${id}`;
    const other = refreshCookieOf(await login(username));

    await queuedBehind(
      ctx,
      (tx) => tx.select().from(RefreshTokens).where(and(eq(RefreshTokens.UserId, id), isNull(RefreshTokens.RevokedAt))).for('update'),
      [() => refreshWith(other), () => refreshWith(spent)],
    );

    expect(await liveSessions()).toBe(0);
  });

  it('refuses a sign-in when the password changes while it is being checked', async () => {
    const newHash = await hashPassword(NEW_PASSWORD);

    const [late] = await queuedBehind(ctx, accountLock(id), [() => login(username)], (tx) =>
      tx.update(Users).set({ PasswordHash: newHash }).where(eq(Users.Id, id)),
    );

    expect([late.status, late.body.code]).toEqual([401, 'INVALID_CREDENTIALS']);
    expect(await liveSessions()).toBe(0);
  });

  it('cutting every session includes the one a sign-in is creating', async () => {
    await queuedBehind<unknown>(ctx, (tx) => tx.execute(drizzleSql`lock table "RolePermissions" in access exclusive mode`), [
      () => login(username),
      () => ctx.app.get(UsersService).cutAllSessions(id, 'test'),
    ]);

    expect(await liveSessions()).toBe(0);
  });
});

describe('guards', () => {
  const tokenOf = async (username: string) => `Bearer ${(await login(username)).body.accessToken}`;

  it('no token ⇒ 401', async () => {
    expect((await http.get('/api/guard-test/audit')).status).toBe(401);
  });

  const getAs = async (path: string, username: string) => {
    const token = await tokenOf(username);
    return http.get(path).set('Authorization', token);
  };

  it('missing permission ⇒ 403 FORBIDDEN (OPERATOR and ADMIN on audit:view)', async () => {
    for (const user of ['t4a_operator', 't4a_company']) {
      const r = await getAs('/api/guard-test/audit', user);
      expect(r.status).toBe(403);
      expect(r.body.code).toBe('FORBIDDEN');
    }
  });

  it('SUPER_ADMIN passes', async () => {
    expect((await getAs('/api/guard-test/audit', 't4a_admin')).status).toBe(200);
  });

  it('@LoginOnly lets any logged-in user through', async () => {
    expect((await getAs('/api/guard-test/login-only', 't4a_viewer')).status).toBe(200);
    expect((await http.get('/api/guard-test/login-only')).status).toBe(401);
  });

  it('a handler without a permission decorator is 403 even for SUPER_ADMIN', async () => {
    expect((await getAs('/api/guard-test/bare', 't4a_admin')).status).toBe(403);
  });
});

afterEach(() => {
  process.env.AUTH_PASSWORD_LOGIN_ENABLED = 'true';
});
