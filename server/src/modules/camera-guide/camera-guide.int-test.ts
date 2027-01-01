import type supertest from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import { bearerFor, bootHttpContext, createTestUsers, dropTestUsers, eventually, withGrants, type HttpContext } from '../../test/int-helpers';
import { mobileSignIn, testDevice, type TestDevice } from '../../test/mobile-session';
import { sealBindingTicket } from '../auth/device-binding/binding-ticket';
import { sealDownloadTicket } from '../evidence-export/download-ticket';
import { streamUrlKey } from '../streaming/url-seal';
import { sealGuidePass, type GuidePass } from './guide-pass';

const USER_PREFIX = 'tguide_';
const PASSWORD = 'Test@12345';
const admin = `${USER_PREFIX}admin`;
const operator = `${USER_PREFIX}operator`;
const viewer = `${USER_PREFIX}viewer`;
const leader = `${USER_PREFIX}leader`;
const SESSION = '/api/camera-guide/session';
const ACCESS = '/api/camera-guide/access';
const OPEN = '/api/camera-guide/open';
const TICKET = '/api/mobile/camera-guide/ticket';
const MINUTE = 60_000;

let ctx: HttpContext;
let users: Map<string, bigint>;

const idOf = (username: string) => users.get(username)!;
const webToken = (username: string) => bearerFor(ctx.http, username, PASSWORD);
const cookiesOf = (res: supertest.Response) => ([] as string[]).concat(res.headers['set-cookie'] ?? []);
const guideCookieOf = (res: supertest.Response) => cookiesOf(res).find((cookie) => cookie.startsWith('camera_guide='));
const asSent = (cookie: string | undefined) => present(cookie).split(';')[0];
const present = (cookie: string | undefined): string => {
  if (!cookie) throw new Error('no camera_guide cookie in the response');
  return cookie;
};
const openOnWeb = (token: string) => ctx.http.post(SESSION).set('Authorization', token);
const access = (cookie?: string) => (cookie === undefined ? ctx.http.get(ACCESS) : ctx.http.get(ACCESS).set('Cookie', cookie));
const webCookie = async (username: string) => asSent(guideCookieOf(await openOnWeb(await webToken(username))));
const sealedCookie = (pass: GuidePass, ttlMs: number) => `camera_guide=${sealGuidePass('cookie', pass, ttlMs, streamUrlKey())}`;
const askTicket = (token: string) => ctx.http.post(TICKET).set('Authorization', token);

async function signInPhone(device: TestDevice = testDevice()): Promise<{ token: string; deviceId: string }> {
  const session = await mobileSignIn(ctx.http, leader, PASSWORD, device);
  expect(session.status).toBe(200);
  const token = `Bearer ${session.body.accessToken as string}`;
  const [row] = await ctx.sql`
    select "Id" from "UserDevices" where "UserId" = ${idOf(leader)} and "InstallationId" = ${device.installationId}`;
  return { token, deviceId: String(row.Id) };
}

const dropPhones = async () => {
  await ctx.sql`delete from "RefreshTokens" where "UserId" = ${idOf(leader)}`;
  await ctx.sql`delete from "UserDevices" where "UserId" = ${idOf(leader)}`;
};

async function whileUserIs(username: string, change: 'suspended' | 'deleted', run: () => Promise<void>) {
  const id = idOf(username);
  await (change === 'suspended'
    ? ctx.sql`update "Users" set "Status" = 2 where "Id" = ${id}`
    : ctx.sql`update "Users" set "IsDeleted" = true where "Id" = ${id}`);
  try {
    await run();
  } finally {
    await ctx.sql`update "Users" set "Status" = 1, "IsDeleted" = false where "Id" = ${id}`;
  }
}

beforeAll(async () => {
  ctx = await bootHttpContext();
  await dropTestUsers(ctx.sql, [`${USER_PREFIX}%`]);
  users = await createTestUsers(
    ctx.sql,
    [
      { username: admin, role: 'SUPER_ADMIN' },
      { username: operator, role: 'OPERATOR' },
      { username: viewer, role: 'VIEWER' },
      { username: leader, role: 'TEAM_LEADER' },
    ],
    await hashPassword(PASSWORD),
  );
});

beforeEach(dropPhones);

afterAll(async () => {
  await dropPhones();
  await dropTestUsers(ctx.sql, [`${USER_PREFIX}%`]);
  await ctx.close();
});

describe('opening the guide on the web', () => {
  it.each([[admin], [operator], [viewer]])('%s gets a cookie that opens the guide files', async (username) => {
    const token = await webToken(username);
    const opened = await openOnWeb(token);

    expect(opened.status).toBe(204);
    const cookie = present(guideCookieOf(opened));
    expect(cookie).toMatch(/; Max-Age=28800; Path=\/nwl-mpt230\/; Expires=[^;]+; HttpOnly; SameSite=Lax$/);
    expect(cookie).not.toContain(token.replace('Bearer ', ''));
    expect((await access(asSent(cookie))).status).toBe(204);
  });

  it('needs a signed-in user', async () => {
    const res = await ctx.http.post(SESSION);
    expect([res.status, res.body.code]).toEqual([401, 'UNAUTHORIZED']);
    expect(cookiesOf(res)).toEqual([]);
  });

  it('needs devices:read', async () => {
    const token = await webToken(viewer);
    const res = await withGrants(ctx.sql, 'VIEWER', ['dashboard:view'], () => openOnWeb(token));
    expect([res.status, res.body.code]).toEqual([403, 'FORBIDDEN']);
    expect(cookiesOf(res)).toEqual([]);
  });

  it('is closed to the phone of a team leader, who uses a ticket', async () => {
    const { token } = await signInPhone();
    const res = await openOnWeb(token);
    expect([res.status, res.body.code]).toEqual([403, 'FORBIDDEN']);
    expect(cookiesOf(res)).toEqual([]);
  });
});

describe('checking a guide file request', () => {
  it('without a cookie ⇒ 401', async () => {
    const res = await access();
    expect([res.status, res.body.code]).toEqual([401, 'UNAUTHORIZED']);
  });

  it.each([
    ['made up', () => 'camera_guide=made-up'],
    ['another key', () => `camera_guide=${sealGuidePass('cookie', { userId: idOf(operator), device: null }, MINUTE, Buffer.alloc(32, 9))}`],
    ['expired', () => sealedCookie({ userId: idOf(operator), device: null }, -1)],
    ['a ticket in its place', () => `camera_guide=${sealGuidePass('ticket', { userId: idOf(operator), device: null }, MINUTE, streamUrlKey())}`],
    ['an unknown account', () => sealedCookie({ userId: 9_000_000_000n, device: null }, MINUTE)],
  ])('a cookie that is %s ⇒ 401', async (_what, cookie) => {
    expect((await access(cookie())).status).toBe(401);
  });

  it.each(['suspended', 'deleted'] as const)('stops at once when the account is %s', async (change) => {
    const cookie = await webCookie(operator);
    await whileUserIs(operator, change, async () => {
      expect((await access(cookie)).status).toBe(401);
    });
    expect((await access(cookie)).status).toBe(204);
  });

  it('stops when the role loses devices:read', async () => {
    const cookie = await webCookie(viewer);
    expect((await withGrants(ctx.sql, 'VIEWER', ['dashboard:view'], () => access(cookie))).status).toBe(401);
    expect((await access(cookie)).status).toBe(204);
  });

  it('is not rate limited: one page loads many files', async () => {
    const cookie = await webCookie(operator);
    const answers = new Set<number>();
    for (let round = 0; round < 15; round += 1) {
      for (const res of await Promise.all(Array.from({ length: 20 }, () => access(cookie)))) answers.add(res.status);
    }
    expect([...answers]).toEqual([204]);
  });
});

describe('leaving the web', () => {
  const CLEARED = 'camera_guide=; Path=/nwl-mpt230/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax';

  it('logout clears the guide cookie', async () => {
    const token = await webToken(operator);
    const res = await ctx.http.post('/api/auth/logout').set('Authorization', token);
    expect(res.status).toBe(204);
    expect(guideCookieOf(res)).toBe(CLEARED);
  });

  it('changing the password signs the web out and clears it too', async () => {
    const token = await webToken(viewer);
    try {
      const res = await ctx.http.post('/api/auth/change-password').set('Authorization', token)
        .send({ oldPassword: PASSWORD, newPassword: 'New-Password-1' });
      expect(res.status).toBe(204);
      expect(guideCookieOf(res)).toBe(CLEARED);
    } finally {
      await ctx.sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)} where "Id" = ${idOf(viewer)}`;
    }
  });

  it('logout of the app sets no cookie at all', async () => {
    const session = await mobileSignIn(ctx.http, leader, PASSWORD);
    const res = await ctx.http.post('/api/auth/logout').send({ refreshToken: session.body.refreshToken });
    expect(res.status).toBe(204);
    expect(cookiesOf(res)).toEqual([]);
  });
});

describe('opening the guide from the app', () => {
  it('a team leader trades a ticket for the cookie without signing in again', async () => {
    const { token } = await signInPhone();
    const asked = await askTicket(token);
    expect(asked.status).toBe(201);
    expect(asked.body).toEqual({ url: expect.stringMatching(/^\/api\/camera-guide\/open\?ticket=[\w-]+$/), expiresIn: 60 });
    expect(asked.body.url).not.toContain(token.replace('Bearer ', ''));

    const opened = await ctx.http.get(asked.body.url);
    expect([opened.status, opened.headers.location]).toEqual([302, '/nwl-mpt230/']);
    expect(opened.headers['cache-control']).toBe('no-store');
    expect(opened.headers['referrer-policy']).toBe('no-referrer');
    const cookie = present(guideCookieOf(opened));
    expect(cookie).toMatch(/; Max-Age=28800; Path=\/nwl-mpt230\/; Expires=[^;]+; HttpOnly; SameSite=Lax$/);
    expect((await access(asSent(cookie))).status).toBe(204);
  });

  it('needs a signed-in phone', async () => {
    const res = await ctx.http.post(TICKET);
    expect([res.status, res.body.code]).toEqual([401, 'UNAUTHORIZED']);
  });

  it.each([[admin], [operator]])('is not for a web account: %s', async (username) => {
    const res = await askTicket(await webToken(username));
    expect([res.status, res.body.code]).toEqual([403, 'FORBIDDEN']);
  });

  it('needs devices:read', async () => {
    const { token } = await signInPhone();
    const res = await withGrants(ctx.sql, 'TEAM_LEADER', ['work-orders:read'], () => askTicket(token));
    expect([res.status, res.body.code]).toEqual([403, 'FORBIDDEN']);
  });

  const ticketFor = (pass: GuidePass, ttlMs: number, key = streamUrlKey()) => sealGuidePass('ticket', pass, ttlMs, key);
  const someone = (): GuidePass => ({ userId: idOf(operator), device: null });
  it.each([
    ['missing', () => undefined],
    ['made up', () => 'made-up'],
    ['from another key', () => ticketFor(someone(), MINUTE, Buffer.alloc(32, 9))],
    ['expired', () => ticketFor(someone(), -1)],
    ['the value of a guide cookie', () => sealGuidePass('cookie', someone(), MINUTE, streamUrlKey())],
    ['a download ticket', () => sealDownloadTicket({ kind: 'evidence-export', exportId: 1n, userId: idOf(operator), fileName: 'a.mp4' }, streamUrlKey())],
    ['a device binding ticket', () => sealBindingTicket({ userId: idOf(leader), installationId: 'i', platform: 1, deviceName: null, purpose: 'login', stamp: 's' }, streamUrlKey())],
  ])('a ticket that is %s ⇒ 401 and no cookie', async (_what, ticket) => {
    const value = ticket();
    const res = await ctx.http.get(OPEN).query(value === undefined ? {} : { ticket: value });
    expect([res.status, res.body.code]).toEqual([401, 'CAMERA_GUIDE_TICKET_INVALID']);
    expect(cookiesOf(res)).toEqual([]);
    expect(res.headers.location).toBeUndefined();
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });

  it('a revoked phone can neither use its ticket nor keep reading', async () => {
    const { token, deviceId } = await signInPhone();
    const { body } = await askTicket(token);
    const cookie = asSent(guideCookieOf(await ctx.http.get(body.url)));
    await ctx.sql`update "UserDevices" set "IsRevoked" = true where "Id" = ${deviceId}`;

    const res = await ctx.http.get(body.url);
    expect([res.status, res.body.code]).toEqual([401, 'CAMERA_GUIDE_TICKET_INVALID']);
    expect(cookiesOf(res)).toEqual([]);
    expect((await access(cookie)).status).toBe(401);
  });

  it('a phone that was bound again needs a new ticket', async () => {
    const device = testDevice();
    const first = await signInPhone(device);
    const cookie = asSent(guideCookieOf(await ctx.http.get((await askTicket(first.token)).body.url)));
    await signInPhone(device);
    expect((await access(cookie)).status).toBe(401);
  });

  it('a suspended team leader cannot use a ticket that is still fresh', async () => {
    const { token } = await signInPhone();
    const { body } = await askTicket(token);
    await whileUserIs(leader, 'suspended', async () => {
      expect((await ctx.http.get(body.url)).status).toBe(401);
    });
  });
});

describe('audit log', () => {
  const entries = (username: string) => ctx.sql`
    select "Action", "ResourceType", "HttpMethod", "RequestPath", "Result", "Changes"::text as "Changes"
    from "AuditLogs" where "ActorUsername" = ${username} and "RequestPath" like '%camera-guide%' order by "Id"`;

  it('keeps who opened the guide, never the ticket', async () => {
    await ctx.sql`delete from "AuditLogs" where "ActorUsername" in (${operator}, ${leader})`;
    await openOnWeb(await webToken(operator));
    const { token } = await signInPhone();
    const { body } = await askTicket(token);
    await ctx.http.get(body.url);

    const web = await eventually(async () => {
      const rows = await entries(operator);
      return rows.length > 0 && rows;
    });
    const app = await eventually(async () => {
      const rows = await entries(leader);
      return rows.length > 0 && rows;
    });
    expect(web).toEqual([expect.objectContaining({ Action: 'OPEN_CAMERA_GUIDE', ResourceType: 'CameraGuide', HttpMethod: 'POST', RequestPath: SESSION, Result: 1 })]);
    expect(app).toEqual([expect.objectContaining({ Action: 'OPEN_CAMERA_GUIDE', ResourceType: 'CameraGuide', HttpMethod: 'POST', RequestPath: TICKET, Result: 1 })]);
    expect(JSON.stringify(app)).not.toContain(body.url.split('ticket=')[1]);
    const [{ leaked }] = await ctx.sql`select count(*)::int as leaked from "AuditLogs" where "RequestPath" like '%camera-guide/open%'`;
    expect(leaked).toBe(0);
  });
});
