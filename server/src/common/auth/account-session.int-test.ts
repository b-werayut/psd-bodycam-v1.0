import supertest from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bearerFor,
  bootHttpContext,
  createTestUsers,
  dropTestUsers,
  withGrants,
  type HttpContext,
} from '../../test/int-helpers';
import { mobileSignIn } from '../../test/mobile-session';
import { hashPassword } from './password';
import { ROLE_PERMISSIONS } from './permission-catalog';

const PREFIX = 'tacs_';
const PASSWORD = 'Test@12345';

let ctx: HttpContext;
let http: ReturnType<typeof supertest>;
let ids: Map<string, bigint>;
let superAdmin: string;

const idOf = (name: string) => ids.get(`${PREFIX}${name}`)!;
const signIn = (name: string) => bearerFor(http, `${PREFIX}${name}`, PASSWORD);
const get = (path: string, token: string) => http.get(path).set('Authorization', token);
const setRole = (name: string, role: string) =>
  ctx.sql`update "Users" set "RoleId" = (select "Id" from "Roles" where "Code" = ${role}) where "Id" = ${idOf(name)}`;

beforeAll(async () => {
  ctx = await bootHttpContext();
  http = supertest(ctx.app.getHttpServer());
  ids = await createTestUsers(
    ctx.sql,
    [
      { username: `${PREFIX}super`, role: 'SUPER_ADMIN' },
      { username: `${PREFIX}admin`, role: 'ADMIN' },
      { username: `${PREFIX}operator`, role: 'OPERATOR' },
      { username: `${PREFIX}leader`, role: 'TEAM_LEADER' },
    ],
    await hashPassword(PASSWORD),
  );
  superAdmin = await signIn('super');
});

beforeEach(async () => {
  await ctx.sql`update "Users" set "Status" = 1, "IsDeleted" = false where "Id" in ${ctx.sql([...ids.values()])}`;
  await setRole('admin', 'ADMIN');
  await setRole('operator', 'OPERATOR');
  await setRole('leader', 'TEAM_LEADER');
});

afterAll(async () => {
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.close();
});

describe('a web access token that has not expired yet', () => {
  it('stops working the moment its account is suspended, so it cannot create another ADMIN', async () => {
    const token = await signIn('admin');
    const suspended = await http.patch(`/api/users/${idOf('admin')}/access`).set('Authorization', superAdmin).send({ enabled: false });
    expect(suspended.status).toBe(200);

    const created = await http
      .post('/api/users')
      .set('Authorization', token)
      .send({ username: `${PREFIX}made`, firstName: 'x', lastName: '', roleCode: 'ADMIN', employeeCode: 'TACS-MADE' });

    expect([created.status, created.body.code]).toEqual([401, 'UNAUTHORIZED']);
    expect(await ctx.sql`select 1 from "Users" where "Username" = ${`${PREFIX}made`}`).toHaveLength(0);
  });

  it('stops working the moment its account is deleted', async () => {
    const token = await signIn('operator');
    await ctx.sql`update "Users" set "IsDeleted" = true where "Id" = ${idOf('operator')}`;

    expect((await get('/api/work-orders', token)).status).toBe(401);
  });

  it('follows the role the account has now, not the one it signed in with', async () => {
    const token = await signIn('admin');
    expect((await get('/api/users', token)).status).toBe(200);

    await setRole('admin', 'VIEWER');

    expect((await get('/api/users', token)).status).toBe(403);
    expect((await get('/api/work-orders', token)).status).toBe(200);
  });

  it('follows the permissions the role has now', async () => {
    const token = await signIn('operator');
    await withGrants(ctx.sql, 'OPERATOR', ['dashboard:view'], async () => {
      expect((await get('/api/tracking/positions', token)).status).toBe(403);
      expect((await get('/api/dashboard/overview', token)).status).toBe(200);
    });
    expect((await get('/api/tracking/positions', token)).status).toBe(200);
    expect(ROLE_PERMISSIONS.OPERATOR).toContain('tracking:view');
  });
});

it('a phone token is refused as soon as its account is no longer a team leader, even when the new role holds more', async () => {
  const phone = await mobileSignIn(http, `${PREFIX}leader`, PASSWORD);
  const token = `Bearer ${phone.body.accessToken as string}`;
  expect((await get('/api/mobile/me', token)).status).toBe(200);

  await setRole('leader', 'ADMIN');

  const r = await get('/api/users', token);
  expect([r.status, r.body.code]).toEqual([401, 'DEVICE_REVOKED']);
});
