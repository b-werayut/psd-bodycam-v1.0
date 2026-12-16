import supertest from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../../../common/auth/password';
import { DRIZZLE } from '../../../db/db.constants';
import type { DrizzleDB } from '../../../db/db.types';
import {
  bearerFor,
  bootHttpContext,
  createTestUsers,
  dropTestUsers,
  eventually,
  recordingGateway,
  type HttpContext,
  type TestSql,
} from '../../../test/int-helpers';
import type { RealtimeGateway } from '../../realtime/realtime.gateway';
import { SetupCodeRequestPublisher } from './setup-code-request.publisher';

const PASSWORD = 'Test@12345';
const PREFIX = 't17r_';

let ctx: HttpContext;
let sql: TestSql;
let http: ReturnType<typeof supertest>;
let ids: Map<string, bigint>;
let admin: string;
let since: Date;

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
      { username: `${PREFIX}admin`, role: 'ADMIN' },
      { username: `${PREFIX}op`, role: 'OPERATOR' },
      { username: `${PREFIX}viewer`, role: 'VIEWER' },
      { username: `${PREFIX}off`, role: 'VIEWER', status: 2 },
      { username: `${PREFIX}lead`, role: 'TEAM_LEADER' },
    ],
    await hashPassword(PASSWORD),
  );
  admin = await bearerFor(http, `${PREFIX}admin`, PASSWORD);
  [{ since }] = await sql`select now() as since`;
});

afterAll(async () => {
  await dropTestUsers(sql, [`${PREFIX}%`]);
  await ctx.close();
});

const idOf = (name: string) => ids.get(`${PREFIX}${name}`)!;
const ask = (username: string) => http.post('/api/auth/setup-code-request').send({ username });
const requestedAt = async (name: string): Promise<Date | null> => {
  const [row] = await sql`select "SetupCodeRequestedAt" from "Users" where "Id" = ${idOf(name)}`;
  return row.SetupCodeRequestedAt as Date | null;
};
const auditOf = (name: string) =>
  eventually(async () => {
    const rows = await sql`select "Result", "Changes" from "AuditLogs"
      where "Action" = 'REQUEST_SETUP_CODE' and "ActorUsername" = ${`${PREFIX}${name}`} and "OccurredAt" >= ${since}
      order by "Id" desc`;
    return rows.length > 0 ? rows : undefined;
  });
const list = () => http.get('/api/users/setup-code-requests').set('Authorization', admin);

describe('POST /api/auth/setup-code-request', () => {
  it('records the request of a web account, pushes it once and audits it', async () => {
    const publish = vi.spyOn(ctx.app.get(SetupCodeRequestPublisher), 'publish');

    expect((await ask(` ${PREFIX}OP `)).status).toBe(204);

    expect(await requestedAt('op')).toBeInstanceOf(Date);
    expect(publish).toHaveBeenCalledWith({ userId: String(idOf('op')), username: `${PREFIX}op`, displayName: `Test ${PREFIX}op` });
    expect((await auditOf('op')).map((r) => r.Result)).toEqual([1]);
  });

  it('answers 204 for every other case and records nothing', async () => {
    const publish = vi.spyOn(ctx.app.get(SetupCodeRequestPublisher), 'publish');

    for (const name of ['nobody', 'root', 'lead', 'off']) expect((await ask(`${PREFIX}${name}`)).status).toBe(204);

    expect(publish).not.toHaveBeenCalled();
    for (const name of ['root', 'lead', 'off']) expect(await requestedAt(name)).toBeNull();
    expect((await auditOf('nobody'))[0]).toMatchObject({ Result: 2, Changes: { reason: 'unknown-user' } });
    expect((await auditOf('root'))[0]?.Changes).toEqual({ reason: 'not-applicable' });
    expect((await auditOf('lead'))[0]?.Changes).toEqual({ reason: 'not-applicable' });
    expect((await auditOf('off'))[0]?.Changes).toEqual({ reason: 'inactive' });
  });

  it('does not notify again within an hour, but does after it', async () => {
    const publish = vi.spyOn(ctx.app.get(SetupCodeRequestPublisher), 'publish');

    await ask(`${PREFIX}viewer`);
    const first = await requestedAt('viewer');
    await ask(`${PREFIX}viewer`);
    expect(await requestedAt('viewer')).toEqual(first);
    expect(publish).toHaveBeenCalledTimes(1);

    await sql`update "Users" set "SetupCodeRequestedAt" = now() - interval '61 minutes' where "Id" = ${idOf('viewer')}`;
    await ask(`${PREFIX}viewer`);
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it('rejects a missing username', async () => {
    const r = await http.post('/api/auth/setup-code-request').send({});
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('VALIDATION_FAILED');
  });
});

describe('setup code requests for admins', () => {
  it('lists recent requests newest first and shows them on the user row', async () => {
    await ask(`${PREFIX}op`);
    await ask(`${PREFIX}viewer`);
    await sql`update "Users" set "SetupCodeRequestedAt" = now() - interval '1 day' where "Id" = ${idOf('op')}`;

    const r = await list();
    expect(r.status).toBe(200);
    const mine = (r.body as { username: string; requestedAt: string }[]).filter((x) => x.username.startsWith(PREFIX));
    expect(mine.map((x) => x.username)).toEqual([`${PREFIX}viewer`, `${PREFIX}op`]);
    expect(mine[0]).toMatchObject({ userId: String(idOf('viewer')), displayName: `Test ${PREFIX}viewer` });

    const row = await http.get(`/api/users/${idOf('viewer')}`).set('Authorization', admin);
    expect(row.body.passwordSetup.requestedAt).toEqual(mine[0].requestedAt);
  });

  it('hides requests older than 7 days', async () => {
    await ask(`${PREFIX}op`);
    await sql`update "Users" set "SetupCodeRequestedAt" = now() - interval '8 days' where "Id" = ${idOf('op')}`;

    const mine = ((await list()).body as { username: string }[]).filter((x) => x.username.startsWith(PREFIX));
    expect(mine).toEqual([]);
    const row = await http.get(`/api/users/${idOf('op')}`).set('Authorization', admin);
    expect(row.body.passwordSetup.requestedAt).toBeNull();
    expect((await http.post(`/api/users/setup-code-requests/${idOf('op')}/dismiss`).set('Authorization', admin)).status).toBe(404);
  });

  it('issuing a setup code clears the request', async () => {
    await ask(`${PREFIX}op`);
    expect((await http.post(`/api/users/${idOf('op')}/setup-code`).set('Authorization', admin)).status).toBe(200);
    expect(await requestedAt('op')).toBeNull();
  });

  it('dismiss clears the request once, then 404', async () => {
    await ask(`${PREFIX}op`);
    const dismiss = () => http.post(`/api/users/setup-code-requests/${idOf('op')}/dismiss`).set('Authorization', admin);

    expect((await dismiss()).status).toBe(204);
    expect(await requestedAt('op')).toBeNull();
    const again = await dismiss();
    expect(again.status).toBe(404);
    expect(again.body.code).toBe('NOT_FOUND');
  });

  it('needs users:manage', async () => {
    const operator = await bearerFor(http, `${PREFIX}op`, PASSWORD);
    expect((await http.get('/api/users/setup-code-requests').set('Authorization', operator)).status).toBe(403);
    expect((await http.post(`/api/users/setup-code-requests/${idOf('op')}/dismiss`).set('Authorization', operator)).status).toBe(403);
  });

  it('pushes users:setup-code-requested to account managers only', async () => {
    const recorded = recordingGateway();
    const publisher = new SetupCodeRequestPublisher(ctx.app.get<DrizzleDB>(DRIZZLE), recorded.gateway as unknown as RealtimeGateway);
    const event = { userId: String(idOf('op')), username: `${PREFIX}op`, displayName: `Test ${PREFIX}op` };

    await publisher.publish(event);

    const rooms = recorded.emits.filter(([, name]) => name === 'users:setup-code-requested').map(([room]) => room);
    expect(rooms).toEqual(expect.arrayContaining([`user:${idOf('root')}`, `user:${idOf('root2')}`, `user:${idOf('admin')}`]));
    expect(rooms).not.toContain(`user:${idOf('op')}`);
    expect(rooms).not.toContain(`user:${idOf('lead')}`);
    expect(recorded.emits.find(([room]) => room === `user:${idOf('admin')}`)?.[2]).toEqual(event);
  });
});
