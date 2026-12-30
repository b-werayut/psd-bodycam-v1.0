import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearerFor, bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../test/int-helpers';
import { phoneBearerFor } from '../../test/mobile-session';
import { hashPassword } from './password';

const PREFIX = 't5g_';
const PASSWORD = 'Test@12345';
const leader = `${PREFIX}leader`;
const viewer = `${PREFIX}viewer`;

let ctx: HttpContext;
let leaderToken: string;
let leaderWebToken: string;
let viewerToken: string;

beforeAll(async () => {
  ctx = await bootHttpContext();
  await createTestUsers(
    ctx.sql,
    [
      { username: leader, role: 'TEAM_LEADER' },
      { username: viewer, role: 'VIEWER' },
    ],
    await hashPassword(PASSWORD),
  );
  leaderToken = await phoneBearerFor(ctx.http, leader, PASSWORD);
  leaderWebToken = await bearerFor(ctx.http, leader, PASSWORD);
  viewerToken = await bearerFor(ctx.http, viewer, PASSWORD);
});

afterAll(async () => {
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.close();
});

const get = (path: string, token: string) => ctx.http.get(path).set('Authorization', token);

describe('team scope allowlist at the guard', () => {
  it.each(['/api/work-orders', '/api/devices', '/api/dashboard/overview', '/api/alerts', '/api/tracking/positions'])(
    'team leader is refused on %s',
    async (path) => {
      const r = await get(path, leaderToken);
      expect(r.status).toBe(403);
      expect(r.body.code).toBe('FORBIDDEN');
    },
  );

  it('team leader passes on team-scoped routes', async () => {
    expect((await get('/api/auth/me', leaderToken)).status).toBe(200);
    expect((await get('/api/streams/sessions', leaderToken)).status).toBe(200);
  });

  it('a refusal is audited with the team-scope reason', async () => {
    await get('/api/work-orders', leaderToken);
    const [row] = await ctx.sql`
      select "Action", "Changes" from "AuditLogs"
      where "ActorUsername" = ${leader} and "RequestPath" = '/api/work-orders'
      order by "Id" desc limit 1`;
    expect(row.Action).toBe('ACCESS_DENIED');
    expect((row.Changes as { deniedReason?: string }).deniedReason).toBe('team-scope');
  });

  it('extra grants do not open web endpoints', async () => {
    await ctx.sql`
      insert into "RolePermissions" ("RoleId", "PermissionId")
      select r."Id", p."Id" from "Roles" r, "Permissions" p
      where r."Code" = 'TEAM_LEADER' and p."Code" = 'dashboard:view'
      on conflict do nothing`;
    try {
      expect((await get('/api/dashboard/overview', leaderToken)).status).toBe(403);
    } finally {
      await ctx.sql`
        delete from "RolePermissions"
        where "RoleId" = (select "Id" from "Roles" where "Code" = 'TEAM_LEADER')
          and "PermissionId" = (select "Id" from "Permissions" where "Code" = 'dashboard:view')`;
    }
  });

  it('viewer is unaffected', async () => {
    expect((await get('/api/work-orders', viewerToken)).status).toBe(200);
  });
});

describe('a team leader signed in without a bound phone', () => {
  it('can only see that the web is not for them', async () => {
    expect((await get('/api/auth/me', leaderWebToken)).status).toBe(200);
  });

  it.each([
    '/api/mobile/me',
    '/api/mobile/jobs?status=open',
    '/api/notifications',
    '/api/notifications/unread-count',
    '/api/notifications/push-tokens',
    '/api/streams/sessions',
    '/api/auth/devices',
  ])('is refused on %s, which works from the phone', async (path) => {
    const refused = await get(path, leaderWebToken);
    expect([refused.status, refused.body.code]).toEqual([403, 'FORBIDDEN']);
    expect((await get(path, leaderToken)).status).toBe(200);
  });

  it('cannot open live video', async () => {
    const r = await ctx.http.post('/api/streams/live').set('Authorization', leaderWebToken).send({ deviceCode: 'T5G-NONE' });
    expect([r.status, r.body.code]).toEqual([403, 'FORBIDDEN']);
  });

  it('leaves an audit row that says the phone is missing', async () => {
    await get('/api/mobile/me', leaderWebToken);
    const [row] = await ctx.sql`
      select "Changes" from "AuditLogs"
      where "ActorUsername" = ${leader} and "RequestPath" = '/api/mobile/me' and "Action" = 'ACCESS_DENIED'
      order by "Id" desc limit 1`;
    expect((row.Changes as { deniedReason?: string }).deniedReason).toBe('phone-required');
  });
});
