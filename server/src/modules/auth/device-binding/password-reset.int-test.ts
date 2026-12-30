import { randomUUID } from 'node:crypto';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../../../common/auth/password';
import { NOTIFICATION_PUSH_QUEUE } from '../../../common/queue/queue.module';
import { accountLock, bootHttpContext, createTestUsers, dropTestUsers, queuedBehind, type HttpContext } from '../../../test/int-helpers';
import { deviceBody, mobileSignIn, TEST_PIN, testDevice, type TestDevice } from '../../../test/mobile-session';
import { streamUrlKey } from '../../streaming/url-seal';
import { AUTH_CODE_PURPOSE, AUTH_CODE_STATUS, openAuthCode } from './auth-code';
import { AuthCodeRequestsService } from './auth-code-requests.service';
import { PASSWORD_RESET_CODE_TTL_MS } from './limits';

const PREFIX = 't7r_';
const PASSWORD = 'Test@12345';
const NEW_PASSWORD = 'Night@Shift2026';
const leader = `${PREFIX}leader`;
const EMPLOYEE_CODE = 'T7R-LEAD';
const PHONE = '081-234-5678';

let ctx: HttpContext;
let http: ReturnType<typeof supertest>;
let leaderId: bigint;

type Bound = { device: TestDevice; deviceId: string; refreshToken: string };

const bind = async (pushToken: string | null = `t7r-fcm-${randomUUID()}`): Promise<Bound> => {
  const device = testDevice();
  const r = await mobileSignIn(http, leader, PASSWORD, device, pushToken ? { pushToken } : {});
  if (r.status !== 200) throw new Error(`bind failed: ${r.status} ${JSON.stringify(r.body)}`);
  return { device, deviceId: r.body.device.id as string, refreshToken: r.body.refreshToken as string };
};

const request = (installationId: string, pin = TEST_PIN) =>
  http.post('/api/auth/password-reset/request').send({ employeeCode: EMPLOYEE_CODE, phone: '+66812345678', pin, installationId });

const verify = (requestId: string, installationId: string, code: string, newPassword = NEW_PASSWORD) =>
  http.post('/api/auth/password-reset/verify').send({ requestId, installationId, code, newPassword });

const sentCode = async (requestId: string): Promise<string> => {
  const [row] = await ctx.sql`select "CodeSealed" from "AuthCodeRequests" where "Id" = ${requestId}`;
  const code = openAuthCode(row.CodeSealed as string, streamUrlKey());
  if (!code) throw new Error('no sealed code');
  return code;
};

const wrongCodeFor = (code: string) => (code === '0000' ? '1111' : '0000');

const requestRow = async (requestId: string) => {
  const [row] = await ctx.sql`select "Status", "Purpose", "CodeAttempts", "UsedAt", "CodeSealed" from "AuthCodeRequests" where "Id" = ${requestId}`;
  return row;
};

beforeAll(async () => {
  ctx = await bootHttpContext();
  http = supertest(ctx.app.getHttpServer());
  const ids = await createTestUsers(ctx.sql, [{ username: leader, role: 'TEAM_LEADER' }], await hashPassword(PASSWORD));
  leaderId = ids.get(leader)!;
  await ctx.sql`update "Users" set "EmployeeCode" = ${EMPLOYEE_CODE}, "Phone" = ${PHONE} where "Id" = ${leaderId}`;
});

beforeEach(async () => {
  await ctx.sql`delete from "AuthCodeRequests" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "Notifications" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "PushTokens" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "RefreshTokens" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "UserDevices" where "UserId" = ${leaderId}`;
  await ctx.sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)}, "SelfServiceFailedCount" = 0,
                "SelfServiceLockedAt" = null, "LastSelfResetAt" = null, "FailedLoginCount" = 0, "LockedUntil" = null
                where "Id" = ${leaderId}`;
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.close();
});

describe('password reset by the team leader', () => {
  it('request then verify sets the new password and login works', async () => {
    const b = await bind();
    const queue = ctx.app.get(NOTIFICATION_PUSH_QUEUE, { strict: false }) as { add: (...a: unknown[]) => Promise<unknown> };
    const add = vi.spyOn(queue, 'add');
    await ctx.sql`update "Users" set "FailedLoginCount" = 3, "LockedUntil" = now() + interval '15 minutes' where "Id" = ${leaderId}`;

    const asked = await request(b.device.installationId);
    expect(asked.status).toBe(200);
    expect(asked.body.expiresIn).toBe(300);
    const requestId = asked.body.requestId as string;
    expect(await requestRow(requestId)).toMatchObject({ Status: 2, Purpose: 2, CodeAttempts: 0 });
    expect(add).toHaveBeenCalledWith(expect.any(String), { authCodeRequestId: requestId }, expect.objectContaining({ jobId: `auth-code-push-${requestId}` }));

    const done = await verify(requestId, b.device.installationId, await sentCode(requestId));
    expect(done.status).toBe(204);

    const row = await requestRow(requestId);
    expect(row.Status).toBe(3);
    expect(row.UsedAt).not.toBeNull();
    expect(row.CodeSealed).toBeNull();
    const [user] = await ctx.sql`select "LastSelfResetAt", "FailedLoginCount", "LockedUntil" from "Users" where "Id" = ${leaderId}`;
    expect(user.LastSelfResetAt).not.toBeNull();
    expect([user.FailedLoginCount, user.LockedUntil]).toEqual([0, null]);

    const login = await http.post('/api/auth/login').send({ username: leader, password: NEW_PASSWORD, device: deviceBody(testDevice()) });
    expect(login.status).toBe(200);
    expect(typeof login.body.bindingTicket).toBe('string');
    const [notice] = await ctx.sql`select "Data" from "Notifications" where "UserId" = ${leaderId} and "Data"->>'event' = 'password-reset'`;
    expect(notice.Data).toEqual({ event: 'password-reset' });
  });

  it('wrong pin answers SELF_SERVICE_INVALID and counts', async () => {
    const b = await bind();
    const r = await request(b.device.installationId, '999999');

    expect([r.status, r.body.code]).toEqual([400, 'SELF_SERVICE_INVALID']);
    const [user] = await ctx.sql`select "SelfServiceFailedCount" from "Users" where "Id" = ${leaderId}`;
    expect(user.SelfServiceFailedCount).toBe(1);
    const [{ count }] = await ctx.sql`select count(*)::int as count from "AuthCodeRequests" where "UserId" = ${leaderId}`;
    expect(count).toBe(0);
  });

  it('an account without a PIN answers SELF_SERVICE_INVALID', async () => {
    const b = await bind();
    await ctx.sql`update "Users" set "PinHash" = null where "Id" = ${leaderId}`;
    const r = await request(b.device.installationId);
    expect([r.status, r.body.code]).toEqual([400, 'SELF_SERVICE_INVALID']);
  });

  it('a code of an account suspended after the request answers CODE_INVALID', async () => {
    const b = await bind();
    const { body } = await request(b.device.installationId);
    await ctx.sql`update "Users" set "Status" = 2 where "Id" = ${leaderId}`;
    try {
      const r = await verify(body.requestId, b.device.installationId, await sentCode(body.requestId));
      expect([r.status, r.body.code]).toEqual([400, 'CODE_INVALID']);
      const login = await http.post('/api/auth/login').send({ username: leader, password: NEW_PASSWORD });
      expect(login.status).not.toBe(200);
    } finally {
      await ctx.sql`update "Users" set "Status" = 1 where "Id" = ${leaderId}`;
    }
  });

  it('code from another installation answers CODE_INVALID', async () => {
    const b = await bind();
    const { body } = await request(b.device.installationId);

    const r = await verify(body.requestId, randomUUID(), await sentCode(body.requestId));
    expect([r.status, r.body.code]).toEqual([400, 'CODE_INVALID']);
    expect((await requestRow(body.requestId)).Status).toBe(2);
  });

  it('a request id that does not exist answers CODE_INVALID', async () => {
    const r = await verify('987654321', randomUUID(), '1234');
    expect([r.status, r.body.code]).toEqual([400, 'CODE_INVALID']);
  });

  it('fifth wrong code expires the request', async () => {
    const b = await bind();
    const { body } = await request(b.device.installationId);
    const code = await sentCode(body.requestId);
    const wrong = wrongCodeFor(code);

    for (let i = 1; i <= 4; i++) {
      const r = await verify(body.requestId, b.device.installationId, wrong);
      expect([r.status, r.body.code]).toEqual([400, 'CODE_INVALID']);
      expect((await requestRow(body.requestId)).CodeAttempts).toBe(i);
    }
    const fifth = await verify(body.requestId, b.device.installationId, wrong);
    expect([fifth.status, fifth.body.code]).toEqual([410, 'CODE_EXPIRED']);
    expect((await requestRow(body.requestId)).Status).toBe(4);

    const right = await verify(body.requestId, b.device.installationId, code);
    expect([right.status, right.body.code]).toEqual([410, 'CODE_EXPIRED']);
  });

  it('code after 5 minutes answers CODE_EXPIRED', async () => {
    const b = await bind();
    const { body } = await request(b.device.installationId);
    const code = await sentCode(body.requestId);
    await ctx.sql`update "AuthCodeRequests" set "CodeExpiresAt" = now() - interval '1 second' where "Id" = ${body.requestId}`;

    const r = await verify(body.requestId, b.device.installationId, code);
    expect([r.status, r.body.code]).toEqual([410, 'CODE_EXPIRED']);
    expect((await requestRow(body.requestId)).Status).toBe(4);
  });

  it('a used code cannot be used again', async () => {
    const b = await bind();
    const { body } = await request(b.device.installationId);
    const code = await sentCode(body.requestId);
    expect((await verify(body.requestId, b.device.installationId, code)).status).toBe(204);

    const again = await verify(body.requestId, b.device.installationId, code, 'Another@Pass2026');
    expect([again.status, again.body.code]).toEqual([400, 'CODE_INVALID']);
  });

  it('a code checked while a newer one is being issued answers CODE_INVALID and leaves the newer one open', async () => {
    const b = await bind();
    const { body } = await request(b.device.installationId);
    const code = await sentCode(body.requestId);

    const [checked] = await queuedBehind(
      ctx,
      accountLock(leaderId),
      [() => verify(body.requestId, b.device.installationId, code)],
      (tx) =>
        ctx.app.get(AuthCodeRequestsService).open(tx, {
          userId: leaderId,
          purpose: AUTH_CODE_PURPOSE.PASSWORD_RESET,
          installationId: b.device.installationId,
          status: AUTH_CODE_STATUS.CODE_SENT,
          codeTtlMs: PASSWORD_RESET_CODE_TTL_MS,
        }),
    );

    expect([checked.status, checked.body.code]).toEqual([400, 'CODE_INVALID']);
    const rows = await ctx.sql`select "Status" from "AuthCodeRequests" where "UserId" = ${leaderId} order by "Id"`;
    expect(rows.map((r) => r.Status)).toEqual([AUTH_CODE_STATUS.SUPERSEDED, AUTH_CODE_STATUS.CODE_SENT]);
  });

  it('fourth request within an hour answers CODE_RATE_LIMITED', async () => {
    const b = await bind();
    for (let i = 0; i < 3; i++) expect((await request(b.device.installationId)).status).toBe(200);

    const fourth = await request(b.device.installationId);
    expect([fourth.status, fourth.body.code]).toEqual([429, 'CODE_RATE_LIMITED']);
    const rows = await ctx.sql`select "Status" from "AuthCodeRequests" where "UserId" = ${leaderId} order by "Id"`;
    expect(rows.map((r) => r.Status)).toEqual([6, 6, 2]);
  });

  it('concurrent requests leave one open code', async () => {
    const b = await bind();
    const results = await Promise.all([request(b.device.installationId), request(b.device.installationId)]);

    expect(results.every((r) => r.status === 200 || r.status === 429)).toBe(true);
    const rows = await ctx.sql`select "Status" from "AuthCodeRequests" where "UserId" = ${leaderId}`;
    expect(rows.filter((r) => r.Status === 2)).toHaveLength(1);
    expect(rows.filter((r) => r.Status !== 2).every((r) => r.Status === 6)).toBe(true);
  });

  it('no bound device with a push token answers NO_BOUND_DEVICE', async () => {
    const b = await bind(null);
    const r = await request(b.device.installationId);

    expect([r.status, r.body.code]).toEqual([409, 'NO_BOUND_DEVICE']);
    const [{ count }] = await ctx.sql`select count(*)::int as count from "AuthCodeRequests" where "UserId" = ${leaderId}`;
    expect(count).toBe(0);
  });

  it('bindings survive a self reset', async () => {
    const b = await bind();
    const { body } = await request(randomUUID());
    expect((await verify(body.requestId, (await ctx.sql`select "InstallationId" from "AuthCodeRequests" where "Id" = ${body.requestId}`)[0].InstallationId, await sentCode(body.requestId))).status).toBe(204);

    const [device] = await ctx.sql`select "BoundAt", "IsRevoked" from "UserDevices" where "Id" = ${b.deviceId}`;
    expect(device.BoundAt).not.toBeNull();
    expect(device.IsRevoked).toBe(false);
    const refresh = await http.post('/api/auth/refresh').set('x-refresh-token', b.refreshToken).send({});
    expect(refresh.status).toBe(200);
  });
});
