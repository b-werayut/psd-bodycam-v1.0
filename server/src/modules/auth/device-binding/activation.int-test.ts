import supertest from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accountLock,
  bearerFor,
  bootHttpContext,
  createTestUsers,
  dropTestUsers,
  eventually,
  queuedBehind,
  recordingGateway,
  withOneFreeConnection,
  type HttpContext,
} from '../../../test/int-helpers';
import { hashPassword } from '../../../common/auth/password';
import { DRIZZLE } from '../../../db/db.constants';
import type { DrizzleDB } from '../../../db/db.types';
import { bindDevice, deviceBody, TEST_PIN, testDevice, type TestDevice } from '../../../test/mobile-session';
import type { RealtimeGateway } from '../../realtime/realtime.gateway';
import { streamUrlKey } from '../../streaming/url-seal';
import { ActivationRequestPublisher } from './activation-request.publisher';
import { AUTH_CODE_PURPOSE, AUTH_CODE_STATUS, openAuthCode } from './auth-code';
import { AuthCodeRequestsService } from './auth-code-requests.service';

const PREFIX = 't8a_';
const PASSWORD = 'Test@12345';
const NEW_PASSWORD = 'First@Login2026';
const leader = `${PREFIX}leader`;
const EMPLOYEE_CODE = 'T8A-LEAD';

let ctx: HttpContext;
let http: ReturnType<typeof supertest>;
let leaderId: bigint;
let adminId: bigint;
let operatorId: bigint;
let admin: string;
let operator: string;

const askActivation = (device: TestDevice, overrides: Record<string, unknown> = {}) =>
  http.post('/api/auth/activation/request').send({
    employeeCode: EMPLOYEE_CODE,
    phone: '0812345678',
    ...deviceBody(device),
    pushToken: `t8a-fcm-${device.installationId}`,
    ...overrides,
  });

const statusOf = async (requestId: string, installationId: string) => {
  const r = await http.get(`/api/auth/activation/${requestId}`).query({ installationId });
  return r.status === 200 ? (r.body.status as string) : `${r.status} ${r.body.code}`;
};

const approve = (requestId: string, as = admin) => http.post(`/api/users/activation-requests/${requestId}/approve`).set('Authorization', as);
const reject = (requestId: string, as = admin) => http.post(`/api/users/activation-requests/${requestId}/reject`).set('Authorization', as);

const sentCode = async (requestId: string): Promise<string> => {
  const [row] = await ctx.sql`select "CodeSealed" from "AuthCodeRequests" where "Id" = ${requestId}`;
  const code = openAuthCode(row.CodeSealed as string, streamUrlKey());
  if (!code) throw new Error('no sealed code');
  return code;
};

const verifyCode = (requestId: string, installationId: string, code: string) =>
  http.post('/api/auth/activation/verify').send({ requestId, installationId, code });

const requested = async (device: TestDevice = testDevice()) => {
  const r = await askActivation(device);
  expect(r.status).toBe(200);
  return { device, requestId: r.body.requestId as string };
};

beforeAll(async () => {
  ctx = await bootHttpContext();
  http = supertest(ctx.app.getHttpServer());
  const ids = await createTestUsers(
    ctx.sql,
    [
      { username: leader, role: 'TEAM_LEADER' },
      { username: `${PREFIX}admin`, role: 'ADMIN' },
      { username: `${PREFIX}operator`, role: 'OPERATOR' },
    ],
    await hashPassword(PASSWORD),
  );
  leaderId = ids.get(leader)!;
  adminId = ids.get(`${PREFIX}admin`)!;
  operatorId = ids.get(`${PREFIX}operator`)!;
  admin = await bearerFor(ctx.http, `${PREFIX}admin`, PASSWORD);
  operator = await bearerFor(ctx.http, `${PREFIX}operator`, PASSWORD);
  await ctx.sql`update "Users" set "EmployeeCode" = ${EMPLOYEE_CODE}, "Phone" = '081 234 5678', "FirstName" = 'สมชาย', "LastName" = 'ใจดี'
                where "Id" = ${leaderId}`;
});

beforeEach(async () => {
  await ctx.sql`delete from "AuthCodeRequests" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "Notifications" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "PushTokens" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "RefreshTokens" where "UserId" = ${leaderId}`;
  await ctx.sql`delete from "UserDevices" where "UserId" = ${leaderId}`;
  await ctx.sql`update "Users" set "PasswordHash" = null, "PinHash" = null, "SelfServiceFailedCount" = 0, "SelfServiceLockedAt" = null
                where "Id" = ${leaderId}`;
});

afterAll(async () => {
  await ctx.sql`delete from "AuditLogs" where "ActorUsername" like ${`${PREFIX}%`}`;
  await dropTestUsers(ctx.sql, [`${PREFIX}%`]);
  await ctx.close();
});

describe('first activation from the app', () => {
  it('request, approve, verify, bind with newPassword, then pin login works', async () => {
    const { device, requestId } = await requested();
    expect(await statusOf(requestId, device.installationId)).toBe('pending-approval');

    const list = await http.get('/api/users/activation-requests').set('Authorization', admin);
    expect(list.status).toBe(200);
    expect(list.body.data.find((r: { id: string }) => r.id === requestId)).toEqual({
      id: requestId,
      userId: String(leaderId),
      displayName: 'สมชาย ใจดี',
      employeeCode: EMPLOYEE_CODE,
      phoneMasked: '081xxxx678',
      deviceName: 'Pixel 8',
      platform: 1,
      createdAt: expect.any(String),
    });

    expect((await approve(requestId)).status).toBe(204);
    expect(await statusOf(requestId, device.installationId)).toBe('code-sent');
    const [row] = await ctx.sql`select "DecidedBy", "PushToken" from "AuthCodeRequests" where "Id" = ${requestId}`;
    expect(row.DecidedBy).toBe(adminId);

    const verified = await verifyCode(requestId, device.installationId, await sentCode(requestId));
    expect(verified.status).toBe(200);
    expect(verified.body.expiresIn).toBe(600);
    expect(await statusOf(requestId, device.installationId)).toBe('used');

    const bound = await bindDevice(http, verified.body.bindingTicket, device, { newPassword: NEW_PASSWORD });
    expect(bound.status).toBe(200);
    const [stored] = await ctx.sql`select "DeviceName", "Platform" from "UserDevices" where "Id" = ${bound.body.device.id}`;
    expect(stored).toEqual({ DeviceName: 'Pixel 8', Platform: 1 });

    const challenge = (await http.post('/api/auth/pin/challenge').send({ deviceId: bound.body.device.id })).body.challenge as string;
    const pin = await http
      .post('/api/auth/pin/login')
      .send({ deviceId: bound.body.device.id, challenge, signature: device.key.sign(challenge), pin: TEST_PIN });
    expect(pin.status).toBe(200);
    const login = await http.post('/api/auth/login').send({ username: leader, password: NEW_PASSWORD, device: deviceBody(testDevice()) });
    expect(login.status).toBe(200);
  });

  it('request for an account that already has a password answers SELF_SERVICE_INVALID', async () => {
    await ctx.sql`update "Users" set "PasswordHash" = ${await hashPassword(PASSWORD)} where "Id" = ${leaderId}`;
    const r = await askActivation(testDevice());

    expect([r.status, r.body.code]).toEqual([400, 'SELF_SERVICE_INVALID']);
    const [{ count }] = await ctx.sql`select count(*)::int as count from "AuthCodeRequests" where "UserId" = ${leaderId}`;
    expect(count).toBe(0);
  });

  it('request with an unknown employee code answers SELF_SERVICE_INVALID', async () => {
    const r = await askActivation(testDevice(), { employeeCode: 'NOBODY-1' });
    expect([r.status, r.body.code]).toEqual([400, 'SELF_SERVICE_INVALID']);
  });

  it('request needs only one free database connection, so many at once cannot block the whole API', async () => {
    const r = await withOneFreeConnection(ctx, () => askActivation(testDevice()).timeout(5_000));

    expect(r.status).toBe(200);
  });

  it('status from another installation answers NOT_FOUND', async () => {
    const { requestId } = await requested();
    expect(await statusOf(requestId, testDevice().installationId)).toBe('404 NOT_FOUND');
  });

  it('operator cannot list or approve', async () => {
    const { requestId } = await requested();
    expect((await http.get('/api/users/activation-requests').set('Authorization', operator)).status).toBe(403);
    expect((await approve(requestId, operator)).status).toBe(403);
  });

  it('approving twice answers 409', async () => {
    const { requestId } = await requested();
    expect((await approve(requestId)).status).toBe(204);

    const again = await approve(requestId);
    expect([again.status, again.body.code]).toEqual([409, 'ACTIVATION_REQUEST_STATE_CONFLICT']);
  });

  it('approving a request that does not exist answers 404', async () => {
    const r = await approve('987654321');
    expect(r.status).toBe(404);
  });

  it('rejected request reports rejected status', async () => {
    const { device, requestId } = await requested();
    expect((await reject(requestId)).status).toBe(204);

    expect(await statusOf(requestId, device.installationId)).toBe('rejected');
    expect((await approve(requestId)).status).toBe(409);
  });

  it('unapproved request expires after 24 hours', async () => {
    const { device, requestId } = await requested();
    await ctx.sql`update "AuthCodeRequests" set "RequestExpiresAt" = now() - interval '1 second' where "Id" = ${requestId}`;

    expect(await statusOf(requestId, device.installationId)).toBe('expired');
    const list = await http.get('/api/users/activation-requests').set('Authorization', admin);
    expect(list.body.data.some((r: { id: string }) => r.id === requestId)).toBe(false);
    expect((await approve(requestId)).status).toBe(409);
  });

  it('resend issues a new code and the old one answers CODE_INVALID', async () => {
    const { device, requestId } = await requested();
    await approve(requestId);
    const oldCode = await sentCode(requestId);
    const publish = vi.spyOn(ctx.app.get(ActivationRequestPublisher), 'publish');

    const resent = await http.post(`/api/auth/activation/${requestId}/resend`).send({ installationId: device.installationId });
    expect(resent.status).toBe(200);
    const newId = resent.body.requestId as string;
    expect(publish).toHaveBeenCalledWith(BigInt(newId), 'resend');
    publish.mockRestore();
    expect(newId).not.toBe(requestId);
    const [row] = await ctx.sql`select "DecidedBy", "PushToken", "Status" from "AuthCodeRequests" where "Id" = ${newId}`;
    expect(row).toEqual({ DecidedBy: adminId, PushToken: `t8a-fcm-${device.installationId}`, Status: 2 });

    const stale = await verifyCode(requestId, device.installationId, oldCode);
    expect([stale.status, stale.body.code]).toEqual([400, 'CODE_INVALID']);
    expect((await verifyCode(newId, device.installationId, await sentCode(newId))).status).toBe(200);
  });

  it('lists a resent code until it is used or runs out, never the code issued by approval', async () => {
    const awaiting = async () =>
      ((await http.get('/api/users/activation-requests').set('Authorization', admin)).body.awaitingCode as { id: string }[]).map(
        (r) => r.id,
      );
    const { device, requestId } = await requested();
    await approve(requestId);
    expect(await awaiting()).toEqual([]);

    const first = (await http.post(`/api/auth/activation/${requestId}/resend`).send({ installationId: device.installationId })).body
      .requestId as string;
    const list = await http.get('/api/users/activation-requests').set('Authorization', admin);
    expect(list.body.data).toEqual([]);
    expect(list.body.awaitingCode).toEqual([
      {
        id: first,
        userId: String(leaderId),
        displayName: 'สมชาย ใจดี',
        employeeCode: EMPLOYEE_CODE,
        phoneMasked: '081xxxx678',
        deviceName: 'Pixel 8',
        platform: 1,
        createdAt: expect.any(String),
      },
    ]);

    await ctx.sql`update "AuthCodeRequests" set "CodeExpiresAt" = now() - interval '1 second' where "Id" = ${first}`;
    expect(await awaiting()).toEqual([]);

    const second = (await http.post(`/api/auth/activation/${first}/resend`).send({ installationId: device.installationId })).body
      .requestId as string;
    expect(await awaiting()).toEqual([second]);
    expect((await verifyCode(second, device.installationId, await sentCode(second))).status).toBe(200);
    expect(await awaiting()).toEqual([]);
  });

  it('a sent code that ran out reports expired', async () => {
    const { device, requestId } = await requested();
    await approve(requestId);
    expect(await statusOf(requestId, device.installationId)).toBe('code-sent');
    await ctx.sql`update "AuthCodeRequests" set "CodeExpiresAt" = now() - interval '1 second' where "Id" = ${requestId}`;
    expect(await statusOf(requestId, device.installationId)).toBe('expired');
  });

  it('a request stored without a platform resends and verifies as Android', async () => {
    const { device, requestId } = await requested();
    await approve(requestId);
    await ctx.sql`update "AuthCodeRequests" set "Platform" = null where "Id" = ${requestId}`;

    const resent = await http.post(`/api/auth/activation/${requestId}/resend`).send({ installationId: device.installationId });
    expect(resent.status).toBe(200);
    const newId = resent.body.requestId as string;
    const [row] = await ctx.sql`select "Platform" from "AuthCodeRequests" where "Id" = ${newId}`;
    expect(row.Platform).toBeNull();

    const verified = await verifyCode(newId, device.installationId, await sentCode(newId));
    expect(verified.status).toBe(200);
    const bound = await bindDevice(http, verified.body.bindingTicket as string, device, { newPassword: NEW_PASSWORD });
    expect(bound.status).toBe(200);
    const [stored] = await ctx.sql`select "Platform" from "UserDevices" where "Id" = ${bound.body.device.id as string}`;
    expect(stored.Platform).toBe(1);
  });

  it('an iOS request binds as iOS', async () => {
    const { device, requestId } = await requested({ ...testDevice(), platform: 2 });
    await approve(requestId);
    const verified = await verifyCode(requestId, device.installationId, await sentCode(requestId));
    expect(verified.status).toBe(200);
    const bound = await bindDevice(http, verified.body.bindingTicket as string, device, { newPassword: NEW_PASSWORD });
    expect(bound.status).toBe(200);
    const [stored] = await ctx.sql`select "Platform" from "UserDevices" where "Id" = ${bound.body.device.id as string}`;
    expect(stored.Platform).toBe(2);
  });

  it('approving an account that is no longer pending answers 409', async () => {
    const { requestId } = await requested();
    await ctx.sql`update "Users" set "PasswordHash" = 'set-elsewhere' where "Id" = ${leaderId}`;
    const r = await approve(requestId);
    expect([r.status, r.body.code]).toEqual([409, 'ACTIVATION_REQUEST_STATE_CONFLICT']);
  });

  it('a resend that meets a new request of the same account answers 409 and leaves the new one open', async () => {
    const { device, requestId } = await requested();
    await approve(requestId);

    const [resent] = await queuedBehind(
      ctx,
      accountLock(leaderId),
      [() => http.post(`/api/auth/activation/${requestId}/resend`).send({ installationId: device.installationId })],
      (tx) =>
        ctx.app.get(AuthCodeRequestsService).open(tx, {
          userId: leaderId,
          purpose: AUTH_CODE_PURPOSE.ACTIVATION,
          installationId: testDevice().installationId,
          status: AUTH_CODE_STATUS.PENDING_APPROVAL,
        }),
    );

    expect([resent.status, resent.body.code]).toEqual([409, 'ACTIVATION_REQUEST_STATE_CONFLICT']);
    const rows = await ctx.sql`select "Status" from "AuthCodeRequests" where "UserId" = ${leaderId} order by "Id"`;
    expect(rows.map((r) => r.Status)).toEqual([AUTH_CODE_STATUS.SUPERSEDED, AUTH_CODE_STATUS.PENDING_APPROVAL]);
  });

  it('resend from another installation answers NOT_FOUND', async () => {
    const { requestId } = await requested();
    await approve(requestId);
    const r = await http.post(`/api/auth/activation/${requestId}/resend`).send({ installationId: testDevice().installationId });
    expect([r.status, r.body.code]).toEqual([404, 'NOT_FOUND']);
  });

  it('an expired code cannot be resent after reset-access', async () => {
    const { device, requestId } = await requested();
    await approve(requestId);
    await ctx.sql`update "AuthCodeRequests" set "Status" = 4, "CodeSealed" = null where "Id" = ${requestId}`;
    expect((await http.post(`/api/users/${leaderId}/reset-access`).set('Authorization', admin)).status).toBe(200);

    const r = await http.post(`/api/auth/activation/${requestId}/resend`).send({ installationId: device.installationId });
    expect([r.status, r.body.code]).toEqual([409, 'ACTIVATION_REQUEST_STATE_CONFLICT']);
    const [open] = await ctx.sql`select count(*)::int as n from "AuthCodeRequests" where "UserId" = ${leaderId} and "Status" in (1, 2)`;
    expect(open.n).toBe(0);
  });

  it('a suspended account cannot resend', async () => {
    const { device, requestId } = await requested();
    await approve(requestId);
    await ctx.sql`update "Users" set "Status" = 2 where "Id" = ${leaderId}`;
    try {
      const r = await http.post(`/api/auth/activation/${requestId}/resend`).send({ installationId: device.installationId });
      expect([r.status, r.body.code]).toEqual([409, 'ACTIVATION_REQUEST_STATE_CONFLICT']);
    } finally {
      await ctx.sql`update "Users" set "Status" = 1 where "Id" = ${leaderId}`;
    }
  });

  it('approve and reject audit rows point at the team leader', async () => {
    for (const [action, decide] of [
      ['APPROVE_ACTIVATION', approve],
      ['REJECT_ACTIVATION', reject],
    ] as const) {
      const { requestId } = await requested();
      expect((await decide(requestId)).status).toBe(204);
      const row = await eventually(async () => {
        const [found] = await ctx.sql`
          select "ResourceType", "ResourceId" from "AuditLogs"
          where "Action" = ${action} and "ActorUsername" = ${`${PREFIX}admin`}
          order by "OccurredAt" desc limit 1`;
        return found;
      });
      expect(row).toEqual({ ResourceType: 'Users', ResourceId: leaderId });
      await ctx.sql`delete from "AuthCodeRequests" where "UserId" = ${leaderId}`;
    }
  });

  it('resend before approval answers 409', async () => {
    const { device, requestId } = await requested();
    const r = await http.post(`/api/auth/activation/${requestId}/resend`).send({ installationId: device.installationId });
    expect([r.status, r.body.code]).toEqual([409, 'ACTIVATION_REQUEST_STATE_CONFLICT']);
  });

  it('a new request replaces the open one', async () => {
    const first = await requested();
    const second = await requested();
    expect(await statusOf(first.requestId, first.device.installationId)).toBe('expired');
    expect(await statusOf(second.requestId, second.device.installationId)).toBe('pending-approval');
  });

  it('admins receive users:activation-requested with the requester', async () => {
    const { requestId } = await requested();
    const recorded = recordingGateway();
    const publisher = new ActivationRequestPublisher(ctx.app.get<DrizzleDB>(DRIZZLE), recorded.gateway as unknown as RealtimeGateway);

    await publisher.publish(BigInt(requestId), 'request');

    const sent = recorded.emits.filter(([, event]) => event === 'users:activation-requested');
    const rooms = sent.map(([room]) => room);
    expect(rooms).toContain(`user:${adminId}`);
    expect(rooms).not.toContain(`user:${operatorId}`);
    expect(rooms).not.toContain(`user:${leaderId}`);
    expect(sent.find(([room]) => room === `user:${adminId}`)?.[2]).toEqual({
      kind: 'request',
      displayName: 'สมชาย ใจดี',
      employeeCode: EMPLOYEE_CODE,
      deviceName: 'Pixel 8',
    });
    expect(recorded.emits.filter(([, event]) => event === 'users:changed')).toEqual([
      ['users', 'users:changed', {}],
    ]);
  });

  it('a missing request pushes nothing', async () => {
    const recorded = recordingGateway();
    const publisher = new ActivationRequestPublisher(ctx.app.get<DrizzleDB>(DRIZZLE), recorded.gateway as unknown as RealtimeGateway);

    await publisher.publish(0n, 'resend');

    expect(recorded.emits).toEqual([]);
  });
});
