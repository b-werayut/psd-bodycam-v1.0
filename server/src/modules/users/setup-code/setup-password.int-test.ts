import supertest from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { REVOKE_REASON } from '../session-revocation.notifier';

const PASSWORD = 'Test@12345';
const NEW_PASSWORD = 'Brand-New-Pass-1';
const PREFIX = 't17p_';
const INVALID = {
  status: 400,
  code: 'SETUP_CODE_INVALID',
  message: 'ชื่อผู้ใช้หรือรหัสตั้งค่าไม่ถูกต้อง หรือรหัสหมดอายุแล้ว',
};

let ctx: HttpContext;
let sql: TestSql;
let http: ReturnType<typeof supertest>;
let ids: Map<string, bigint>;
let root: string;

beforeAll(async () => {
  ctx = await bootHttpContext();
  sql = ctx.sql;
  http = supertest(ctx.app.getHttpServer());
});

beforeEach(async () => {
  vi.restoreAllMocks();
  await dropTestUsers(sql, [`${PREFIX}%`]);
  ids = await createTestUsers(
    sql,
    [
      { username: `${PREFIX}root`, role: 'SUPER_ADMIN' },
      { username: `${PREFIX}root2`, role: 'SUPER_ADMIN' },
      { username: `${PREFIX}op`, role: 'OPERATOR' },
      { username: `${PREFIX}lead`, role: 'TEAM_LEADER' },
    ],
    await hashPassword(PASSWORD),
  );
  root = await bearerFor(http, `${PREFIX}root`, PASSWORD);
});

afterAll(async () => {
  await dropTestUsers(sql, [`${PREFIX}%`]);
  await ctx.close();
});

const issue = async (name: string): Promise<string> => {
  const r = await http.post(`/api/users/${ids.get(`${PREFIX}${name}`)}/setup-code`).set('Authorization', root);
  expect(r.status).toBe(200);
  return r.body.setupCode as string;
};
const setup = (username: string, setupCode: string, newPassword = NEW_PASSWORD) =>
  http.post('/api/auth/setup-password').send({ username, setupCode, newPassword });
const login = (username: string, password: string) => http.post('/api/auth/login').send({ username, password });
const failure = (r: supertest.Response) => ({ status: r.status, code: r.body.code, message: r.body.message });
const plantCode = async (name: string, code: string) => {
  await sql`update "Users" set "SetupCodeHash" = ${await hashPassword(code)}, "SetupCodeExpiresAt" = now() + interval '1 hour'
            where "Id" = ${ids.get(`${PREFIX}${name}`)!}`;
};
const codeRow = async (name: string) => {
  const [row] = await sql`select "SetupCodeHash", "SetupCodeExpiresAt", "SetupCodeAttempts" from "Users"
                          where "Id" = ${ids.get(`${PREFIX}${name}`)!}`;
  return row;
};

describe('POST /api/auth/setup-password', () => {
  it('sets the password: new login works, old refresh dies, code is single use', async () => {
    const gateway = ctx.app.get(RealtimeGateway);
    const revoked = vi.spyOn(gateway, 'revokeUserSessions');
    const before = await login(`${PREFIX}op`, PASSWORD);
    const cookie = ([] as string[]).concat(before.headers['set-cookie']).find((c) => c.startsWith('refresh_token='))!.split(';')[0];
    await sql`update "Users" set "FailedLoginCount" = 2 where "Id" = ${ids.get(`${PREFIX}op`)!}`;
    const code = await issue('op');

    expect((await setup(`${PREFIX}op`, code)).status).toBe(204);

    expect((await login(`${PREFIX}op`, NEW_PASSWORD)).status).toBe(200);
    expect((await login(`${PREFIX}op`, PASSWORD)).status).toBe(401);
    expect((await http.post('/api/auth/refresh').set('Cookie', cookie)).status).toBe(401);
    expect(revoked).toHaveBeenCalledWith(ids.get(`${PREFIX}op`), {
      scope: 'account',
      reason: REVOKE_REASON.SETUP_PASSWORD,
      code: 'password-setup',
    });
    expect(await codeRow('op')).toEqual({ SetupCodeHash: null, SetupCodeExpiresAt: null, SetupCodeAttempts: 0 });
    expect(failure(await setup(`${PREFIX}op`, code, 'Another-Pass-12'))).toEqual(INVALID);
  });

  it('accepts lower case, dashes and whitespace, and a username in any case', async () => {
    const code = await issue('op');
    expect((await setup(` ${PREFIX.toUpperCase()}OP `, ` ${code.toLowerCase()}\n`)).status).toBe(204);
  });

  it('answers the same SETUP_CODE_INVALID for every reason', async () => {
    const code = await issue('op');
    expect(failure(await setup(`${PREFIX}nobody`, code))).toEqual(INVALID);
    expect(failure(await setup(`${PREFIX}op`, 'ZZZZ-ZZZZ'))).toEqual(INVALID);

    await sql`update "Users" set "SetupCodeExpiresAt" = now() - interval '1 minute' where "Id" = ${ids.get(`${PREFIX}op`)!}`;
    expect(failure(await setup(`${PREFIX}op`, code))).toEqual(INVALID);

    for (const name of ['root2', 'lead']) {
      await plantCode(name, 'ABCDEFGH');
      expect(failure(await setup(`${PREFIX}${name}`, 'ABCD-EFGH'))).toEqual(INVALID);
    }

    await plantCode('op', 'ABCDEFGH');
    await sql`update "Users" set "IsDeleted" = true, "DeletedAt" = now() where "Id" = ${ids.get(`${PREFIX}op`)!}`;
    expect(failure(await setup(`${PREFIX}op`, 'ABCD-EFGH'))).toEqual(INVALID);
    expect((await login(`${PREFIX}root2`, NEW_PASSWORD)).status).toBe(401);
  });

  it('a user without a pending code gets SETUP_CODE_INVALID and keeps the password', async () => {
    expect(failure(await setup(`${PREFIX}op`, 'ABCD-EFGH'))).toEqual(INVALID);
    expect((await login(`${PREFIX}op`, PASSWORD)).status).toBe(200);
  });

  it('5 wrong codes clear it', async () => {
    const code = await issue('op');
    for (let i = 1; i <= 4; i++) {
      expect(failure(await setup(`${PREFIX}op`, 'ZZZZ-ZZZZ'))).toEqual(INVALID);
      expect((await codeRow('op')).SetupCodeAttempts).toBe(i);
    }
    expect(failure(await setup(`${PREFIX}op`, 'ZZZZ-ZZZZ'))).toEqual(INVALID);
    expect(await codeRow('op')).toEqual({ SetupCodeHash: null, SetupCodeExpiresAt: null, SetupCodeAttempts: 0 });
    expect(failure(await setup(`${PREFIX}op`, code))).toEqual(INVALID);
  });

  it('re-issue voids the old code', async () => {
    const old = await issue('op');
    const fresh = await issue('op');
    expect(failure(await setup(`${PREFIX}op`, old))).toEqual(INVALID);
    expect((await setup(`${PREFIX}op`, fresh)).status).toBe(204);
  });

  it('suspended account can set it but login still says ACCOUNT_DISABLED', async () => {
    const code = await issue('op');
    await sql`update "Users" set "Status" = 2 where "Id" = ${ids.get(`${PREFIX}op`)!}`;
    expect((await setup(`${PREFIX}op`, code)).status).toBe(204);
    expect((await login(`${PREFIX}op`, NEW_PASSWORD)).body.code).toBe('ACCOUNT_DISABLED');
  });

  it('concurrent use succeeds once', async () => {
    const code = await issue('op');
    const results = await Promise.all([setup(`${PREFIX}op`, code, 'First-Pass-123'), setup(`${PREFIX}op`, code, 'Second-Pass-123')]);
    expect(results.map((r) => r.status).sort()).toEqual([204, 400]);
  });

  it('validates the new password length', async () => {
    const code = await issue('op');
    const r = await setup(`${PREFIX}op`, code, 'short');
    expect([r.status, r.body.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect((await codeRow('op')).SetupCodeAttempts).toBe(0);
  });

  it('audits SETUP_PASSWORD without the code or the password', async () => {
    const code = await issue('op');
    expect((await setup(`${PREFIX}op`, 'ZZZZ-ZZZZ')).status).toBe(400);
    expect((await setup(`${PREFIX}op`, code)).status).toBe(204);
    const rows = await eventually(async () => {
      const found = await sql`select "Result", "Changes"::text as "Changes" from "AuditLogs"
        where "Action" = 'SETUP_PASSWORD' and "ResourceId" = ${ids.get(`${PREFIX}op`)!} order by "Id"`;
      return found.length === 2 ? found : undefined;
    });
    expect(rows.map((r) => r.Result)).toEqual([2, 1]);
    expect(rows[0].Changes).toContain('wrong-code');
    for (const row of rows) {
      for (const secret of [code, code.replace('-', ''), NEW_PASSWORD, 'ZZZZ']) expect(row.Changes ?? '').not.toContain(secret);
    }
  });
});
