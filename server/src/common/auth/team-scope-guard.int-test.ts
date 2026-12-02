import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearerFor, bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../test/int-helpers';
import { hashPassword } from './password';

const PREFIX = 't5g_';
const PASSWORD = 'Test@12345';
const leader = `${PREFIX}leader`;
const viewer = `${PREFIX}viewer`;

let ctx: HttpContext;
let leaderToken: string;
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
  leaderToken = await bearerFor(ctx.http, leader, PASSWORD);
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
      const token = await bearerFor(ctx.http, leader, PASSWORD);
      expect((await get('/api/dashboard/overview', token)).status).toBe(403);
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
