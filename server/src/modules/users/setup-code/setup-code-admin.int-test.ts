import supertest from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../../../common/auth/password';
import {
  bearerFor,
  bootHttpContext,
  createTestUsers,
  dropTestUsers,
  eventually,
  type HttpContext,
  type TestSql,
} from '../../../test/int-helpers';

const PASSWORD = 'Test@12345';
const PREFIX = 't17a_';
const CODE = /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
const HOUR_MS = 3_600_000;

let ctx: HttpContext;
let sql: TestSql;
let http: ReturnType<typeof supertest>;
let ids: Map<string, bigint>;
let root: string;
let company: string;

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
      { username: `${PREFIX}root`, role: 'SUPER_ADMIN' },
      { username: `${PREFIX}root2`, role: 'SUPER_ADMIN' },
      { username: `${PREFIX}company`, role: 'ADMIN' },
      { username: `${PREFIX}op`, role: 'OPERATOR' },
      { username: `${PREFIX}lead`, role: 'TEAM_LEADER' },
    ],
    await hashPassword(PASSWORD),
  );
  root = await bearerFor(http, `${PREFIX}root`, PASSWORD);
  company = await bearerFor(http, `${PREFIX}company`, PASSWORD);
});

afterAll(async () => {
  await dropTestUsers(sql, [`${PREFIX}%`]);
  await ctx.close();
});

const create = (body: { username: string } & Record<string, unknown>, token = root) =>
  http.post('/api/users').set('Authorization', token).send({ employeeCode: body.username, phone: '0810000000', ...body });
const patch = (id: string | bigint, body: object, token = root) =>
  http.patch(`/api/users/${id}`).set('Authorization', token).send(body);
const issue = (id: string | bigint, token = root) => http.post(`/api/users/${id}/setup-code`).set('Authorization', token);
const login = (username: string, password: string) => http.post('/api/auth/login').send({ username, password });
const plain = (code: string) => code.replace('-', '');

describe('setup code issued by admins', () => {
  it('creates OPERATOR without azureObjectId with a one-time setup code', async () => {
    const created = await create({ username: `${PREFIX}new`, firstName: 'ใหม่', lastName: '', roleCode: 'OPERATOR' }, company);
    expect(created.status).toBe(201);
    expect(created.body.setupCode).toMatch(CODE);
    const expires = new Date(created.body.setupCodeExpiresAt).getTime();
    expect(Math.abs(expires - (Date.now() + 72 * HOUR_MS))).toBeLessThan(60_000);
    expect(created.body.passwordSetup).toEqual({ state: 'pending', expiresAt: created.body.setupCodeExpiresAt, requestedAt: null });
    expect(created.body.hasPassword).toBe(false);

    const one = await http.get(`/api/users/${created.body.id}`).set('Authorization', company);
    expect(one.body).not.toHaveProperty('setupCode');
    expect(one.body.passwordSetup.state).toBe('pending');
    const list = await http.get('/api/users').query({ q: `${PREFIX}new` }).set('Authorization', company);
    expect(list.body.data[0]).not.toHaveProperty('setupCode');

    const [row] = await sql`select "PasswordHash", "SetupCodeHash", "SetupCodeAttempts" from "Users" where "Id" = ${created.body.id}`;
    expect(row.PasswordHash).toBeNull();
    expect(row.SetupCodeHash).not.toContain(plain(created.body.setupCode));
    expect(row.SetupCodeAttempts).toBe(0);
  });

  it('creates with azureObjectId without a code', async () => {
    const created = await create({ username: `${PREFIX}sso`, firstName: 'x', lastName: '', roleCode: 'VIEWER', azureObjectId: 't17a-oid-1' });
    expect(created.status).toBe(201);
    expect([created.body.setupCode, created.body.setupCodeExpiresAt]).toEqual([null, null]);
    expect(created.body.passwordSetup).toEqual({ state: 'none', expiresAt: null, requestedAt: null });
  });

  it('an SSO account can still get a code and log in with a password as a fallback', async () => {
    const created = await create({ username: `${PREFIX}sso2`, firstName: 'x', lastName: '', roleCode: 'OPERATOR', azureObjectId: 't17a-oid-2' }, company);
    expect(created.body.availableActions).toContain('issue-setup-code');

    const issued = await issue(created.body.id, company);
    expect(issued.status).toBe(200);
    const set = await http
      .post('/api/auth/setup-password')
      .send({ username: `${PREFIX}sso2`, setupCode: issued.body.setupCode, newPassword: 'Fallback-Password-1' });
    expect(set.status).toBe(204);

    expect((await login(`${PREFIX}sso2`, 'Fallback-Password-1')).status).toBe(200);
    const [row] = await sql`select "AzureObjectId" from "Users" where "Id" = ${created.body.id}`;
    expect(row.AzureObjectId).toBe('t17a-oid-2');
  });

  it('team leaders and SUPER_ADMIN accounts get no code on create', async () => {
    const leader = await create({ username: `${PREFIX}lead2`, firstName: 'x', lastName: '', roleCode: 'TEAM_LEADER' });
    expect(leader.body.setupCode).toBeNull();
    const superAdmin = await create({ username: `${PREFIX}root3`, firstName: 'x', lastName: '', roleCode: 'SUPER_ADMIN', password: 'Root3-Password-1' });
    expect(superAdmin.status).toBe(201);
    expect(superAdmin.body.setupCode).toBeNull();
    expect(superAdmin.body.passwordSetup.state).toBe('set');
    expect((await login(`${PREFIX}root3`, 'Root3-Password-1')).status).toBe(200);
  });

  it('password on create or patch of a web role answers PASSWORD_SELF_SERVICE', async () => {
    const web = { status: 400, code: 'PASSWORD_SELF_SERVICE', message: 'ผู้ใช้ต้องตั้งรหัสผ่านเอง ใช้ปุ่มออกรหัสตั้งค่า' };
    const created = await create({ username: `${PREFIX}pw`, firstName: 'x', lastName: '', roleCode: 'OPERATOR', password: 'Some-Password-1' }, company);
    expect({ status: created.status, code: created.body.code, message: created.body.message }).toEqual(web);

    const patched = await patch(ids.get(`${PREFIX}op`)!, { password: 'Some-Password-1' });
    expect({ status: patched.status, code: patched.body.code, message: patched.body.message }).toEqual(web);

    const demoted = await patch(ids.get(`${PREFIX}root2`)!, { roleCode: 'ADMIN', password: 'Some-Password-1' });
    expect([demoted.status, demoted.body.code]).toEqual([400, 'PASSWORD_SELF_SERVICE']);

    const leader = await patch(ids.get(`${PREFIX}lead`)!, { password: 'Some-Password-1' });
    expect([leader.body.code, leader.body.message]).toEqual(['PASSWORD_SELF_SERVICE', 'ผู้ใช้ต้องตั้งรหัสผ่านเองในแอป ใช้ปุ่มรีเซ็ตการเข้าใช้']);
  });

  it('SUPER_ADMIN can still reset a SUPER_ADMIN password', async () => {
    const r = await patch(ids.get(`${PREFIX}root2`)!, { password: 'Root2-Password-1' });
    expect(r.status).toBe(200);
    expect((await login(`${PREFIX}root2`, 'Root2-Password-1')).status).toBe(200);
  });

  it('issuing keeps the old password and offers the action', async () => {
    const id = ids.get(`${PREFIX}op`)!;
    const before = await http.get(`/api/users/${id}`).set('Authorization', company);
    expect(before.body.availableActions).toContain('issue-setup-code');
    expect(before.body.passwordSetup).toEqual({ state: 'set', expiresAt: null, requestedAt: null });

    const r = await issue(id, company);
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(['setupCode', 'setupCodeExpiresAt']);
    expect(r.body.setupCode).toMatch(CODE);
    expect((await login(`${PREFIX}op`, PASSWORD)).status).toBe(200);
    const withCode = await http.get(`/api/users/${id}`).set('Authorization', company);
    expect(withCode.body.passwordSetup.state).toBe('pending');
    expect(withCode.body.hasPassword).toBe(true);
  });

  it('issuing works on a suspended account', async () => {
    const id = ids.get(`${PREFIX}op`)!;
    await sql`update "Users" set "Status" = 2 where "Id" = ${id}`;
    expect((await issue(id)).status).toBe(200);
  });

  it('issuing for TEAM_LEADER or SUPER_ADMIN answers SETUP_CODE_NOT_APPLICABLE', async () => {
    for (const name of ['lead', 'root2']) {
      const r = await issue(ids.get(`${PREFIX}${name}`)!);
      expect([r.status, r.body.code]).toEqual([400, 'SETUP_CODE_NOT_APPLICABLE']);
    }
    const leader = await http.get(`/api/users/${ids.get(`${PREFIX}lead`)}`).set('Authorization', root);
    expect(leader.body.availableActions).not.toContain('issue-setup-code');
  });

  it('ADMIN issuing for a SUPER_ADMIN answers 404', async () => {
    const r = await issue(ids.get(`${PREFIX}root2`)!, company);
    expect([r.status, r.body.code]).toEqual([404, 'NOT_FOUND']);
  });

  it('without users:manage the route is forbidden', async () => {
    await createTestUsers(sql, [{ username: `${PREFIX}viewer`, role: 'VIEWER' }], await hashPassword(PASSWORD));
    const viewer = await bearerFor(http, `${PREFIX}viewer`, PASSWORD);
    expect((await issue(ids.get(`${PREFIX}op`)!, viewer)).status).toBe(403);
  });

  it('changing role out of scope drops a pending code; into scope issues none', async () => {
    const id = ids.get(`${PREFIX}op`)!;
    await issue(id);
    expect((await patch(id, { roleCode: 'TEAM_LEADER', phone: '0810000000' })).status).toBe(200);
    const [row] = await sql`select "SetupCodeHash", "SetupCodeExpiresAt", "SetupCodeAttempts" from "Users" where "Id" = ${id}`;
    expect(row).toEqual({ SetupCodeHash: null, SetupCodeExpiresAt: null, SetupCodeAttempts: 0 });

    const back = await patch(ids.get(`${PREFIX}lead`)!, { roleCode: 'VIEWER' });
    expect(back.status).toBe(200);
    expect(back.body).not.toHaveProperty('setupCode');
    expect(back.body.passwordSetup.state).toBe('set');
  });

  it('an expired code with no password shows expired', async () => {
    const created = await create({ username: `${PREFIX}late`, firstName: 'x', lastName: '', roleCode: 'VIEWER' });
    await sql`update "Users" set "SetupCodeExpiresAt" = now() - interval '1 minute' where "Id" = ${created.body.id}`;
    const r = await http.get(`/api/users/${created.body.id}`).set('Authorization', root);
    expect(r.body.passwordSetup).toEqual({ state: 'expired', expiresAt: expect.any(String), requestedAt: null });
  });

  it('audit rows hold no setup code', async () => {
    const created = await create({ username: `${PREFIX}audit`, firstName: 'x', lastName: '', roleCode: 'VIEWER' });
    const issued = await issue(created.body.id);
    const codes = [created.body.setupCode, issued.body.setupCode];
    const rows = await eventually(async () => {
      const found = await sql`select "Action", "Changes"::text as "Changes" from "AuditLogs"
        where "ResourceId" = ${created.body.id} and "Action" in ('CREATE_USER', 'ISSUE_SETUP_CODE')`;
      return found.length === 2 ? found : undefined;
    });
    for (const row of rows) {
      for (const code of codes) {
        expect(row.Changes ?? '').not.toContain(code);
        expect(row.Changes ?? '').not.toContain(plain(code));
      }
    }
  });
});
