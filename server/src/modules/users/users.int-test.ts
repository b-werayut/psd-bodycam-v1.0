import { sql as drizzleSql } from 'drizzle-orm';
import supertest from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { cleanupBooking, ingestJob } from '../../test/booking-fixtures';
import {
  bearerFor,
  bootHttpContext,
  createTestUsers,
  dropTestUsers,
  eventually,
  type HttpContext,
  type TestSql,
} from '../../test/int-helpers';

const PASSWORD = 'Test@12345';
const PREFIX = 't7u_';

let ctx: HttpContext;
let sql: TestSql;
let http: ReturnType<typeof supertest>;
let ids: Map<string, bigint>;
let admin: string;

beforeAll(async () => {
  ctx = await bootHttpContext();
  sql = ctx.sql;
  http = supertest(ctx.app.getHttpServer());
});

beforeEach(async () => {
  await dropTestUsers(sql, [`${PREFIX}%`]);
  ids = await createTestUsers(
    sql,
    [
      { username: `${PREFIX}admin`, role: 'SUPER_ADMIN' },
      { username: `${PREFIX}viewer`, role: 'VIEWER' },
      { username: `${PREFIX}victim`, role: 'OPERATOR', email: 't7u_victim@example.test' },
    ],
    await hashPassword(PASSWORD),
  );
  admin = await bearerFor(http, `${PREFIX}admin`, PASSWORD);
});

afterAll(async () => {
  await dropTestUsers(sql, [`${PREFIX}%`]);
  await ctx.close();
});

const post = (body: { username: string } & Record<string, unknown>) =>
  http.post('/api/users').set('Authorization', admin).send({ employeeCode: body.username.trim().toLowerCase(), ...body });

describe('POST /api/users', () => {
  it('requires a non-blank employee code when creating any role', async () => {
    for (const roleCode of ['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'VIEWER', 'TEAM_LEADER']) {
      for (const employeeCode of [undefined, null, '', '   ', 123, 'x'.repeat(33)]) {
        const response = await http.post('/api/users').set('Authorization', admin).send({
          username: `${PREFIX}required`, firstName: 'Test', lastName: '', roleCode, employeeCode,
        });
        expect([response.status, response.body.code]).toEqual([400, 'VALIDATION_FAILED']);
      }
    }
    expect(await sql`select 1 from "Users" where "Username" = ${`${PREFIX}required`}`).toHaveLength(0);
  });
  it('creates TEAM_LEADER accounts without access to web administration', async () => {
    const username = `${PREFIX}teamleader`;
    const created = await post({ username, firstName: 'หัวหน้า', lastName: 'ทีม', roleCode: 'TEAM_LEADER' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ roleId: '5', roleCode: 'TEAM_LEADER' });
    await sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)} where "Id" = ${created.body.id}`;
    const login = await http.post('/api/auth/login').send({ username, password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.user.permissions).toEqual([
      'tracking:view',
      'work-orders:read',
      'booking:read',
      'devices:read',
      'streaming:view-live',
      'notifications:read',
    ]);
    const authorization = `Bearer ${login.body.accessToken}`;
    for (const path of ['/api/users', '/api/settings', '/api/tracking/positions']) {
      expect((await http.get(path).set('Authorization', authorization)).status).toBe(403);
    }
  });
  it('creates a user with a normalized username and returns the row', async () => {
    const r = await post({ username: ' T7U_Bob ', firstName: 'Bob', lastName: 'Builder', roleCode: 'OPERATOR' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({
      username: 't7u_bob',
      firstName: 'Bob', lastName: 'Builder',
      email: null,
      roleCode: 'OPERATOR',
      roleName: 'ผู้ปฏิบัติการ',
      status: 1,
      lastLoginAt: null,
      azureLinked: false,
    });
    expect(typeof r.body.id).toBe('string');
    expect(r.body).not.toHaveProperty('fullName');
    expect(typeof r.body.roleId).toBe('string');
    expect(r.body.passwordSetup.state).toBe('pending');
    expect(r.body.setupCode).toEqual(expect.any(String));
  });

  it('without a password the account is SSO-only (cannot log in with a password)', async () => {
    const r = await post({ username: `${PREFIX}sso`, firstName: 'SSO', lastName: 'Only', roleCode: 'VIEWER', email: 'sso@example.test' });
    expect(r.status).toBe(201);
    const [row] = await sql`select "PasswordHash" from "Users" where "Username" = ${`${PREFIX}sso`}`;
    expect(row.PasswordHash).toBeNull();
  });

  it('duplicate username (any case) ⇒ 409 USERNAME_TAKEN; duplicate email ⇒ 409 EMAIL_TAKEN', async () => {
    const dupUser = await post({ username: 'T7U_VICTIM', firstName: 'x', lastName: '', roleCode: 'VIEWER' });
    expect(dupUser.status).toBe(409);
    expect(dupUser.body.code).toBe('USERNAME_TAKEN');
    const dupEmail = await post({ username: `${PREFIX}other`, firstName: 'x', lastName: '', roleCode: 'VIEWER', email: 'T7U_VICTIM@example.test' });
    expect(dupEmail.status).toBe(409);
    expect(dupEmail.body.code).toBe('EMAIL_TAKEN');
  });

  it('maps the database constraint when a username is taken after the availability check', async () => {
    const username = `${PREFIX}won-concurrently`;
    const db = ctx.app.get<DrizzleDB>(DRIZZLE);
    const transaction = db.transaction.bind(db);
    const race = vi.spyOn(db, 'transaction').mockImplementationOnce(async (run, options) => {
      await sql`insert into "Users" ("Username", "FirstName", "LastName", "RoleId", "Status")
        select ${username}, 'Winner', '', "Id", 1 from "Roles" where "Code" = 'VIEWER'`;
      return transaction(run, options);
    });
    try {
      const response = await post({ username, firstName: 'Second', lastName: '', roleCode: 'VIEWER' });
      expect([response.status, response.body.code]).toEqual([409, 'USERNAME_TAKEN']);
    } finally {
      race.mockRestore();
    }
    expect(await sql`select "FirstName" from "Users" where "Username" = ${username}`).toEqual([{ FirstName: 'Winner' }]);
  });

  it('unknown role ⇒ 400 UNKNOWN_ROLE; short password ⇒ 400 VALIDATION_FAILED', async () => {
    expect((await post({ username: `${PREFIX}x`, firstName: 'x', lastName: '', roleCode: 'NOPE' })).body.code).toBe('UNKNOWN_ROLE');
    expect((await post({ username: `${PREFIX}x`, firstName: 'x', lastName: '', roleCode: 'VIEWER', password: 'short' })).body.code).toBe(
      'VALIDATION_FAILED',
    );
  });
});

describe('GET /api/users', () => {
  it('filters mobile and web roles before pagination, including mobile accounts without devices', async () => {
    for (const suffix of ['leader1', 'leader2']) {
      expect((await post({ username: `${PREFIX}${suffix}`, firstName: 'Leader', lastName: '', roleCode: 'TEAM_LEADER' })).status).toBe(201);
    }
    expect((await post({ username: `${PREFIX}webadmin`, firstName: 'Admin', lastName: '', roleCode: 'ADMIN' })).status).toBe(201);
    for (const page of [1, 2]) {
      const mobile = await http.get('/api/users').query({ q: PREFIX, accountType: 'mobile', page, pageSize: 1 }).set('Authorization', admin);
      expect(mobile.status).toBe(200);
      expect(mobile.body).toMatchObject({ total: 2, page, pageSize: 1 });
      expect(mobile.body.data).toHaveLength(1);
      expect(mobile.body.data[0]).toMatchObject({ username: `${PREFIX}leader${page}`, roleCode: 'TEAM_LEADER', mobileAccess: { boundDeviceCount: 0 } });
    }
    const web = await http.get('/api/users').query({ q: PREFIX, accountType: 'web' }).set('Authorization', admin);
    expect(web.status).toBe(200);
    expect(web.body.total).toBe(4);
    expect(web.body.data.map((user: { roleCode: string }) => user.roleCode).sort()).toEqual(['ADMIN', 'OPERATOR', 'SUPER_ADMIN', 'VIEWER']);

    await sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)} where "Username" = ${`${PREFIX}webadmin`}`;
    const webAdmin = await bearerFor(http, `${PREFIX}webadmin`, PASSWORD);
    const visible = await http.get('/api/users').query({ q: PREFIX, accountType: 'web' }).set('Authorization', webAdmin);
    expect(visible.status).toBe(200);
    expect(visible.body.total).toBe(3);
    expect(visible.body.data.map((user: { roleCode: string }) => user.roleCode).sort()).toEqual(['ADMIN', 'OPERATOR', 'VIEWER']);

    const all = await http.get('/api/users').query({ q: PREFIX }).set('Authorization', admin);
    expect(all.body.total).toBe(6);
    const invalid = await http.get('/api/users').query({ accountType: 'other' }).set('Authorization', admin);
    expect(invalid.status).toBe(400);
  });

  it('does not expose the removed employees API', async () => {
    expect((await http.get('/api/employees').set('Authorization', admin)).status).toBe(404);
  });
  it('searches first name, surname, and the combined display name', async () => {
    const created = await post({ username: `${PREFIX}names`, firstName: 'สมชาย', lastName: 'ใจดี', roleCode: 'VIEWER' });
    expect(created.status).toBe(201);
    for (const q of ['สมชาย', 'ใจดี', 'สมชาย ใจดี']) {
      const r = await http.get('/api/users').query({ q }).set('Authorization', admin);
      expect(r.status).toBe(200);
      expect(r.body.data.map((u: { id: string }) => u.id)).toContain(created.body.id);
    }
  });

  it('searches by full or partial employee code, including with an account type filter', async () => {
    const mobile = await post({ username: `${PREFIX}mobile`, firstName: 'Mobile', lastName: '', roleCode: 'TEAM_LEADER', employeeCode: 'T7U-EMP-90127' });
    const web = await post({ username: `${PREFIX}web`, firstName: 'Web', lastName: '', roleCode: 'OPERATOR', employeeCode: 'T7U-EMP-90128' });
    expect([mobile.status, web.status]).toEqual([201, 201]);

    const exact = await http.get('/api/users').query({ q: 't7u-emp-90127' }).set('Authorization', admin);
    expect(exact.status).toBe(200);
    expect(exact.body.data.map((user: { id: string }) => user.id)).toEqual([mobile.body.id]);

    const partial = await http.get('/api/users').query({ q: 'EMP-9012', pageSize: 1 }).set('Authorization', admin);
    expect(partial.status).toBe(200);
    expect(partial.body).toMatchObject({ total: 2, pageSize: 1 });
    for (const [accountType, id] of [['mobile', mobile.body.id], ['web', web.body.id]]) {
      const filtered = await http.get('/api/users').query({ q: 'EMP-9012', accountType }).set('Authorization', admin);
      expect(filtered.status).toBe(200);
      expect(filtered.body.data.map((user: { id: string }) => user.id)).toEqual([id]);
    }
  });

  it('returns the paged envelope with string ids and availableActions', async () => {
    const r = await http.get('/api/users').query({ q: PREFIX, pageSize: 50 }).set('Authorization', admin);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ page: 1, pageSize: 50, total: 3 });
    const self = r.body.data.find((u: { username: string }) => u.username === `${PREFIX}admin`);
    const victim = r.body.data.find((u: { username: string }) => u.username === `${PREFIX}victim`);
    expect(typeof victim.id).toBe('string');
    expect(victim.availableActions).toEqual(['edit', 'suspend', 'delete', 'issue-setup-code']);
    expect(self.availableActions).toEqual(['edit']);
  });

  it('filters by role and status', async () => {
    const r = await http.get('/api/users').query({ q: PREFIX, roleCode: 'VIEWER' }).set('Authorization', admin);
    expect(r.body.data.map((u: { username: string }) => u.username)).toEqual([`${PREFIX}viewer`]);
    await sql`update "Users" set "Status" = 2 where "Id" = ${ids.get(`${PREFIX}victim`)!}`;
    const suspended = await http.get('/api/users').query({ q: PREFIX, status: 2 }).set('Authorization', admin);
    expect(suspended.body.data.map((u: { username: string }) => u.username)).toEqual([`${PREFIX}victim`]);
    const active = await http.get('/api/users').query({ q: PREFIX, status: 1 }).set('Authorization', admin);
    expect(active.body.data.map((u: { username: string }) => u.username)).toEqual([`${PREFIX}admin`, `${PREFIX}viewer`]);
  });

  it('VIEWER has no users:read ⇒ 403', async () => {
    const viewer = await bearerFor(http, `${PREFIX}viewer`, PASSWORD);
    expect((await http.get('/api/users').set('Authorization', viewer)).status).toBe(403);
  });

  it('GET /api/users/:id returns one row; unknown id ⇒ 404; bad id ⇒ 400', async () => {
    const r = await http.get(`/api/users/${ids.get(`${PREFIX}victim`)}`).set('Authorization', admin);
    expect(r.status).toBe(200);
    expect(r.body.username).toBe(`${PREFIX}victim`);
    expect((await http.get('/api/users/999999999').set('Authorization', admin)).status).toBe(404);
    expect((await http.get('/api/users/abc').set('Authorization', admin)).status).toBe(400);
  });
});

describe('PATCH /api/users/:id', () => {
  it('renames an unlinked user even when it has email, preserving the ID and allowing the new login', async () => {
    const id = ids.get(`${PREFIX}victim`)!;
    const r = await http.patch(`/api/users/${id}`).set('Authorization', admin).send({ username: ' T7U_Renamed ' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: id.toString(), username: 't7u_renamed', email: 't7u_victim@example.test' });
    const login = await http.post('/api/auth/login').send({ username: 't7u_renamed', password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.user.id).toBe(id.toString());
    expect((await http.post('/api/auth/login').send({ username: `${PREFIX}victim`, password: PASSWORD })).status).toBe(401);
  });

  it('rejects duplicate usernames case-insensitively and keeps Microsoft usernames locked', async () => {
    const id = ids.get(`${PREFIX}victim`)!;
    const duplicate = await http.patch(`/api/users/${id}`).set('Authorization', admin).send({ username: 'T7U_VIEWER' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.code).toBe('USERNAME_TAKEN');
    await sql`update "Users" set "AzureObjectId" = '11111111-2222-3333-4444-555555555555' where "Id" = ${id}`;
    for (const body of [{ username: 't7u_new' }, { username: 't7u_new', azureObjectId: null }]) {
      const linked = await http.patch(`/api/users/${id}`).set('Authorization', admin).send(body);
      expect(linked.status).toBe(409);
      expect(linked.body.code).toBe('MICROSOFT_USERNAME_READ_ONLY');
    }
    const [row] = await sql`select "Username" from "Users" where "Id" = ${id}`;
    expect(row.Username).toBe(`${PREFIX}victim`);
  });
  it('links a Microsoft account and refuses an object ID already linked to another user', async () => {
    const id = ids.get(`${PREFIX}victim`)!;
    const linked = await http.patch(`/api/users/${id}`).set('Authorization', admin).send({ azureObjectId: '22222222-3333-4444-5555-666666666666' });
    expect([linked.status, linked.body.azureLinked]).toEqual([200, true]);

    await sql`update "Users" set "AzureObjectId" = '33333333-4444-5555-6666-777777777777' where "Id" = ${ids.get(`${PREFIX}viewer`)!}`;
    const taken = await http.patch(`/api/users/${id}`).set('Authorization', admin).send({ azureObjectId: '33333333-4444-5555-6666-777777777777' });
    expect([taken.status, taken.body.code]).toEqual([409, 'AZURE_ACCOUNT_TAKEN']);
    const [row] = await sql`select "AzureObjectId" from "Users" where "Id" = ${id}`;
    expect(row.AzureObjectId).toBe('22222222-3333-4444-5555-666666666666');
  });

  it('allows setting and clearing a phone for a Microsoft-managed account', async () => {
    const id = ids.get(`${PREFIX}victim`)!;
    await sql`update "Users" set "AzureObjectId" = '33333333-4444-5555-6666-777777777777' where "Id" = ${id}`;
    const updated = await http.patch(`/api/users/${id}`).set('Authorization', admin).send({ phone: ' 0812345678 ' });
    expect(updated.status).toBe(200);
    expect(updated.body.phone).toBe('0812345678');
    const [row] = await sql`select "Phone" from "Users" where "Id" = ${id}`;
    expect(row.Phone).toBe('0812345678');
    const cleared = await http.patch(`/api/users/${id}`).set('Authorization', admin).send({ phone: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.phone).toBeNull();
  });
  it('lets an unlinked account with email fix its name and email', async () => {
    const id = ids.get(`${PREFIX}victim`)!;
    const r = await http.patch(`/api/users/${id}`).set('Authorization', admin)
      .send({ firstName: 'Fixed', lastName: 'Name', email: 't7u_fixed@example.test' });
    expect(r.status).toBe(200);
    const [row] = await sql`select "FirstName", "LastName", "Email" from "Users" where "Id" = ${id}`;
    expect(row).toEqual({ FirstName: 'Fixed', LastName: 'Name', Email: 't7u_fixed@example.test' });
  });

  it('rejects manual profile changes for linked accounts without writing any fields', async () => {
    const id = ids.get(`${PREFIX}victim`)!;
    await sql`update "Users" set "AzureObjectId" = '33333333-4444-5555-6666-777777777777' where "Id" = ${id}`;
    for (const body of [
      { firstName: 'Changed' }, { lastName: 'Changed' }, { email: 'other@example.test' }, { email: null },
    ]) {
      const r = await http.patch(`/api/users/${id}`).set('Authorization', admin).send({ ...body, roleCode: 'VIEWER' });
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('MICROSOFT_PROFILE_READ_ONLY');
    }
    const [row] = await sql`select "FirstName", "LastName", "Email", "RoleId" from "Users" where "Id" = ${id}`;
    expect(row).toMatchObject({ FirstName: 'Test', LastName: `${PREFIX}victim`, Email: 't7u_victim@example.test' });
    const current = await http.get(`/api/users/${id}`).set('Authorization', admin);
    expect(current.body.roleCode).toBe('OPERATOR');
  });

  it('protects linked Microsoft profiles even without email and allows unchanged fields plus role changes', async () => {
    const id = ids.get(`${PREFIX}viewer`)!;
    const oid = '11111111-2222-3333-4444-555555555555';
    await sql`update "Users" set "AzureObjectId" = ${oid} where "Id" = ${id}`;
    const changed = await http.patch(`/api/users/${id}`).set('Authorization', admin).send({ firstName: 'Changed' });
    expect(changed.status).toBe(409);
    const allowed = await http.patch(`/api/users/${id}`).set('Authorization', admin).send({
      firstName: 'Test', lastName: `${PREFIX}viewer`, email: null, roleCode: 'OPERATOR',
    });
    expect(allowed.status).toBe(200);
    expect(allowed.body.roleCode).toBe('OPERATOR');
  });

  it('updates name, email and role', async () => {
    await sql`update "Users" set "Email" = null where "Id" = ${ids.get(`${PREFIX}victim`)!}`;
    const r = await http
      .patch(`/api/users/${ids.get(`${PREFIX}victim`)}`)
      .set('Authorization', admin)
      .send({ firstName: 'Renamed', lastName: '', email: null, roleCode: 'VIEWER' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ firstName: 'Renamed', lastName: '', email: null, roleCode: 'VIEWER' });
  });

  it('a new password for a SUPER_ADMIN account cuts every session of the user', async () => {
    const extra = await createTestUsers(sql, [{ username: `${PREFIX}root2`, role: 'SUPER_ADMIN' }], await hashPassword(PASSWORD));
    const id = extra.get(`${PREFIX}root2`)!;
    const login = await http.post('/api/auth/login').send({ username: `${PREFIX}root2`, password: PASSWORD });
    const cookie = ([] as string[]).concat(login.headers['set-cookie']).find((c) => c.startsWith('refresh_token='))!.split(';')[0];
    const r = await http.patch(`/api/users/${id}`).set('Authorization', admin).send({ password: 'Reset-Password-1' });
    expect(r.status).toBe(200);
    expect((await http.post('/api/auth/refresh').set('Cookie', cookie)).status).toBe(401);
    expect((await http.post('/api/auth/login').send({ username: `${PREFIX}root2`, password: 'Reset-Password-1' })).status).toBe(200);
  });
});

describe('PATCH /api/users/:id/access', () => {
  it('suspending yourself ⇒ 400 CANNOT_SUSPEND_SELF', async () => {
    const r = await http.patch(`/api/users/${ids.get(`${PREFIX}admin`)}/access`).set('Authorization', admin).send({ enabled: false });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('CANNOT_SUSPEND_SELF');
  });

  it('suspending someone revokes their refresh tokens; restoring lets them back in', async () => {
    const login = await http.post('/api/auth/login').send({ username: `${PREFIX}victim`, password: PASSWORD });
    const cookie = ([] as string[]).concat(login.headers['set-cookie']).find((c) => c.startsWith('refresh_token='))!.split(';')[0];
    const id = ids.get(`${PREFIX}victim`)!;

    const off = await http.patch(`/api/users/${id}/access`).set('Authorization', admin).send({ enabled: false });
    expect(off.status).toBe(200);
    expect(off.body).toMatchObject({ userId: String(id), username: `${PREFIX}victim`, enabled: false, changed: true });
    expect(off.body.revokedSessions).toBeGreaterThanOrEqual(1);
    const [live] = await sql`select count(*)::int as n from "RefreshTokens" where "UserId" = ${id} and "RevokedAt" is null`;
    expect(live.n).toBe(0);
    expect((await http.post('/api/auth/refresh').set('Cookie', cookie)).status).toBe(401);
    expect((await http.post('/api/auth/login').send({ username: `${PREFIX}victim`, password: PASSWORD })).body.code).toBe(
      'ACCOUNT_DISABLED',
    );

    const on = await http.patch(`/api/users/${id}/access`).set('Authorization', admin).send({ enabled: true });
    expect(on.body).toMatchObject({ enabled: true, changed: true });
    expect((await http.post('/api/auth/login').send({ username: `${PREFIX}victim`, password: PASSWORD })).status).toBe(200);
  });

  it('restoring also clears a password lockout', async () => {
    const id = ids.get(`${PREFIX}victim`)!;
    await sql`update "Users" set "FailedLoginCount" = 3, "LockedUntil" = now() + interval '15 minutes' where "Id" = ${id}`;
    await http.patch(`/api/users/${id}/access`).set('Authorization', admin).send({ enabled: true });
    expect((await http.post('/api/auth/login').send({ username: `${PREFIX}victim`, password: PASSWORD })).status).toBe(200);
  });
});

describe('DELETE /api/users/:id', () => {
  it('soft-deletes and frees the username', async () => {
    const id = ids.get(`${PREFIX}victim`)!;
    const r = await http.delete(`/api/users/${id}`).set('Authorization', admin);
    expect(r.status).toBe(204);
    const [user] = await sql`select "IsDeleted" from "Users" where "Id" = ${id}`;
    expect(user.IsDeleted).toBe(true);
    expect((await http.get(`/api/users/${id}`).set('Authorization', admin)).status).toBe(404);
    expect((await post({ username: `${PREFIX}victim`, firstName: 'again', lastName: '', roleCode: 'VIEWER' })).status).toBe(201);
  });

  it('deleting yourself ⇒ 400 CANNOT_DELETE_SELF', async () => {
    const r = await http.delete(`/api/users/${ids.get(`${PREFIX}admin`)}`).set('Authorization', admin);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('CANNOT_DELETE_SELF');
  });

  it('writes are audited', async () => {
    const created = await post({ username: `${PREFIX}audited`, firstName: 'x', lastName: '', roleCode: 'VIEWER' });
    const row = await eventually(async () => {
      const [found] = await sql`select "Action", "Result", "ResourceType", "ResourceId", "Changes" from "AuditLogs"
                                where "Action" = 'CREATE_USER' and "ResourceId" = ${created.body.id}`;
      return found;
    });
    expect(row).toMatchObject({ Action: 'CREATE_USER', Result: 1, ResourceType: 'Users' });
    expect(row.Changes).toMatchObject({ username: `${PREFIX}audited`, roleCode: 'VIEWER' });
  });
});

describe('employee ref of team leader accounts', () => {
  const BOOKING = 'T5U-';
  const NOW = new Date('2097-08-10T03:00:00Z');
  const ingest = (job: Parameters<typeof ingestJob>[3]) => ingestJob(sql, ctx.app.get<DrizzleDB>(DRIZZLE), BOOKING, job, NOW);
  const leaderOf = async (workOrderId: string) => {
    const [row] = await sql`select w."LeaderUserId" as "wo", b."LeaderUserId" as "job"
                            from "WorkOrders" w join "BookingJobs" b on b."Id" = w."BookingJobId" where w."Id" = ${workOrderId}`;
    return row;
  };
  const patch = (id: string | bigint, body: object, token = admin) =>
    http.patch(`/api/users/${id}`).set('Authorization', token).send(body);
  const createLeader = async (suffix: string, ref?: string) => {
    const r = await post({
      username: `${PREFIX}${suffix}`,
      firstName: 'หัวหน้า',
      lastName: suffix,
      roleCode: 'TEAM_LEADER',
      ...(ref === undefined ? {} : { bookingEmployeeRef: ref }),
    });
    if (r.status !== 201) throw new Error(`create leader failed: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body.id as string;
  };

  beforeEach(async () => {
    await cleanupBooking(sql, BOOKING);
  });

  afterAll(async () => {
    await cleanupBooking(sql, BOOKING);
  });

  it('create team leader with employee ref', async () => {
    const r = await post({
      username: `${PREFIX}lead1`,
      firstName: 'หัวหน้า',
      lastName: 'หนึ่ง',
      roleCode: 'TEAM_LEADER',
      bookingEmployeeRef: '  T5U-EMP-1  ',
    });
    expect(r.status).toBe(201);
    expect(r.body.bookingEmployeeRef).toBe('T5U-EMP-1');
    expect((await http.get(`/api/users/${r.body.id}`).set('Authorization', admin)).body.bookingEmployeeRef).toBe('T5U-EMP-1');
    const operator = await post({ username: `${PREFIX}op1`, firstName: 'op', lastName: '', roleCode: 'OPERATOR' });
    expect(operator.body.bookingEmployeeRef).toBeNull();
  });

  it('duplicate employee ref is 409 EMPLOYEE_REF_TAKEN', async () => {
    await createLeader('lead1', 'T5U-EMP-1');
    const second = await createLeader('lead2');

    const created = await post({ username: `${PREFIX}lead3`, firstName: 'x', lastName: '', roleCode: 'TEAM_LEADER', bookingEmployeeRef: 'T5U-EMP-1' });
    expect(created.status).toBe(409);
    expect(created.body).toMatchObject({ code: 'EMPLOYEE_REF_TAKEN', message: 'รหัสอ้างอิง Booking นี้ผูกกับบัญชีอื่นแล้ว' });

    const updated = await patch(second, { bookingEmployeeRef: 'T5U-EMP-1' });
    expect(updated.status).toBe(409);
    expect(updated.body.code).toBe('EMPLOYEE_REF_TAKEN');
  });

  it('employee ref longer than 64 characters is 400', async () => {
    const id = await createLeader('lead1');
    expect((await patch(id, { bookingEmployeeRef: 'x'.repeat(65) })).status).toBe(400);
  });

  it('setting the ref links existing jobs', async () => {
    const workOrderId = await ingest({ jobId: 'T5U-J1', leaderRef: 'T5U-EMP-1' });
    expect(await leaderOf(workOrderId)).toEqual({ wo: null, job: null });
    const id = await createLeader('lead1');

    const r = await patch(id, { bookingEmployeeRef: 'T5U-EMP-1' });

    expect(r.status).toBe(200);
    expect(r.body.bookingEmployeeRef).toBe('T5U-EMP-1');
    expect(await leaderOf(workOrderId)).toEqual({ wo: BigInt(id), job: BigInt(id) });
  });

  it('a new account created with the ref links existing jobs too', async () => {
    const workOrderId = await ingest({ jobId: 'T5U-J2', leaderRef: 'T5U-EMP-2' });
    const id = await createLeader('lead2', 'T5U-EMP-2');
    expect(await leaderOf(workOrderId)).toEqual({ wo: BigInt(id), job: BigInt(id) });
  });

  it('changing the ref unlinks old jobs and ends active leadership', async () => {
    const id = await createLeader('lead1', 'T5U-EMP-1');
    const workOrderId = await ingest({
      jobId: 'T5U-J3',
      status: 'IN_PROGRESS',
      teamRef: 'T5U-TEAM-A',
      leaderRef: 'T5U-EMP-1',
      checkInAt: '2097-08-10T02:00:00Z',
    });
    expect(await leaderOf(workOrderId)).toEqual({ wo: BigInt(id), job: BigInt(id) });
    expect(await sql`select 1 from "TeamMembers" where "UserId" = ${id} and "ValidTo" is null`).toHaveLength(1);

    const r = await patch(id, { bookingEmployeeRef: 'T5U-EMP-9' });

    expect(r.status).toBe(200);
    expect(await leaderOf(workOrderId)).toEqual({ wo: null, job: null });
    expect(await sql`select 1 from "TeamMembers" where "UserId" = ${id} and "ValidTo" is null`).toHaveLength(0);
    expect((await patch(id, { bookingEmployeeRef: '' })).body.bookingEmployeeRef).toBeNull();
  });

  it('a patch without the ref leaves links alone', async () => {
    const id = await createLeader('lead1', 'T5U-EMP-1');
    const workOrderId = await ingest({ jobId: 'T5U-J4', leaderRef: 'T5U-EMP-1' });
    expect((await patch(id, { phone: '0800000000' })).status).toBe(200);
    expect((await patch(id, { bookingEmployeeRef: 'T5U-EMP-1' })).status).toBe(200);
    expect(await leaderOf(workOrderId)).toEqual({ wo: BigInt(id), job: BigInt(id) });
  });

  it('admin cannot set ref on a SUPER_ADMIN account', async () => {
    const more = await createTestUsers(sql, [{ username: `${PREFIX}company`, role: 'ADMIN' }], await hashPassword(PASSWORD));
    expect(more.size).toBe(1);
    const company = await bearerFor(http, `${PREFIX}company`, PASSWORD);
    const r = await patch(ids.get(`${PREFIX}admin`)!, { bookingEmployeeRef: 'T5U-EMP-1' }, company);
    expect(r.status).toBe(404);
    const [row] = await sql`select "BookingEmployeeRef" from "Users" where "Id" = ${ids.get(`${PREFIX}admin`)!}`;
    expect(row.BookingEmployeeRef).toBeNull();
  });
});

it('returns a server error and leaves no account when PostgreSQL rejects an insert in a read-only transaction', async () => {
  const db = ctx.app.get<DrizzleDB>(DRIZZLE);
  const transaction = db.transaction.bind(db);
  const failed = vi.spyOn(db, 'transaction').mockImplementationOnce((run, options) => transaction(async (tx) => {
    await tx.execute(drizzleSql`set transaction read only`);
    return run(tx);
  }, options));
  const username = `${PREFIX}failed-create`;
  try {
    const response = await post({ username, firstName: 'Failed', lastName: '', roleCode: 'VIEWER' });
    expect(response.status).toBe(500);
    expect(response.body.message).not.toContain('read-only transaction');
  } finally {
    failed.mockRestore();
  }
  expect(await sql`select 1 from "Users" where "Username" = ${username}`).toHaveLength(0);
});

describe('employee code and self-service passwords', () => {
  const patchUser = (id: string | bigint, body: object) => http.patch(`/api/users/${id}`).set('Authorization', admin).send(body);

  it('employeeCode is saved, unique case-insensitively, and cleared with null', async () => {
    const created = await post({ username: `${PREFIX}emp1`, firstName: 'หนึ่ง', lastName: '', roleCode: 'TEAM_LEADER', employeeCode: '  emp-7001 ' });
    expect(created.status).toBe(201);
    expect(created.body.employeeCode).toBe('emp-7001');

    const clash = await post({ username: `${PREFIX}emp2`, firstName: 'สอง', lastName: '', roleCode: 'OPERATOR', employeeCode: 'EMP-7001' });
    expect([clash.status, clash.body.code, clash.body.message]).toEqual([409, 'EMPLOYEE_CODE_TAKEN', 'รหัสพนักงานนี้ถูกใช้แล้ว']);
    const viaPatch = await patchUser(ids.get(`${PREFIX}victim`)!, { employeeCode: 'Emp-7001' });
    expect([viaPatch.status, viaPatch.body.code]).toEqual([409, 'EMPLOYEE_CODE_TAKEN']);

    const cleared = await patchUser(created.body.id, { employeeCode: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.employeeCode).toBeNull();
    expect((await patchUser(ids.get(`${PREFIX}victim`)!, { employeeCode: 'EMP-7001' })).body.employeeCode).toBe('EMP-7001');
    expect((await patchUser(created.body.id, { employeeCode: 'x'.repeat(33) })).status).toBe(400);
  });

  it('admin setting a password for TEAM_LEADER answers PASSWORD_SELF_SERVICE', async () => {
    const created = await post({ username: `${PREFIX}selfpw`, firstName: 'x', lastName: '', roleCode: 'TEAM_LEADER', password: PASSWORD });
    expect([created.status, created.body.code]).toEqual([400, 'PASSWORD_SELF_SERVICE']);

    const leader = await post({ username: `${PREFIX}selfpw`, firstName: 'x', lastName: '', roleCode: 'TEAM_LEADER' });
    const patched = await patchUser(leader.body.id, { password: 'Another@12345' });
    expect([patched.status, patched.body.code]).toEqual([400, 'PASSWORD_SELF_SERVICE']);
  });

  it('changing role to TEAM_LEADER with a password answers PASSWORD_SELF_SERVICE', async () => {
    const r = await patchUser(ids.get(`${PREFIX}victim`)!, { roleCode: 'TEAM_LEADER', password: 'Another@12345' });
    expect([r.status, r.body.code]).toEqual([400, 'PASSWORD_SELF_SERVICE']);
  });

  it('non team leaders have no mobileAccess', async () => {
    const r = await http.get(`/api/users/${ids.get(`${PREFIX}victim`)}`).set('Authorization', admin);
    expect(r.body.mobileAccess).toBeNull();
    expect(r.body.employeeCode).toBeNull();
  });
});
