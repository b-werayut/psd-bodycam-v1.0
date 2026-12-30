import { randomUUID } from 'node:crypto';
import type { Queue } from 'bullmq';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import { NOTIFICATION_PUSH, type NotificationPushJob } from '../../common/queue/queue.constants';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { bookingProcessor, cleanupBooking, ingestJob } from '../../test/booking-fixtures';
import {
  bearerFor,
  bootHttpContext,
  createTestUsers,
  dropTestUsers,
  recordingGateway,
  withGrants,
  type HttpContext,
} from '../../test/int-helpers';
import { mobileSignIn, phoneBearerFor, testDevice } from '../../test/mobile-session';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import type { WorkOrderChange } from '../work-orders/work-order-writer.service';
import { TeamJobNotifier } from './team-job-notifier';

const PREFIX = 'T5N-';
const USER_PREFIX = 't5n_';
const PASSWORD = 'Test@12345';
const NOW = new Date('2097-07-10T03:00:00Z');
const CHECK_IN = '2097-07-10T02:00:00Z';
const leadA = `${USER_PREFIX}lead_a`;
const leadB = `${USER_PREFIX}lead_b`;
const viewer = `${USER_PREFIX}viewer`;

let ctx: HttpContext;
let db: DrizzleDB;
let userA: bigint;
let userB: bigint;
let tokenA: string;
let tokenB: string;
let viewerToken: string;

const ingest = (job: Parameters<typeof ingestJob>[3]) => ingestJob(ctx.sql, db, PREFIX, job, NOW);
const notificationsOf = (workOrderId: string) =>
  ctx.sql`select "UserId", "NotificationType", "PushStatus", "Title", "Body", "Data" from "Notifications"
          where "Data"->>'workOrderId' = ${workOrderId} order by "UserId"`;
const get = (path: string, token: string) => ctx.http.get(path).set('Authorization', token);
const mobileLogin = async (username: string) => {
  const device = testDevice({ deviceName: 'Pixel' });
  const installationId = device.installationId;
  const r = await mobileSignIn(ctx.http, username, PASSWORD, device);
  if (r.status !== 200) throw new Error(`mobile login failed: ${r.status}`);
  return { bearer: `Bearer ${r.body.accessToken as string}`, installationId, deviceId: r.body.device.id as string };
};
const pushToken = () => `t5n-fcm-${randomUUID()}-${randomUUID()}`;

beforeAll(async () => {
  ctx = await bootHttpContext();
  db = ctx.app.get<DrizzleDB>(DRIZZLE);
  await cleanupBooking(ctx.sql, PREFIX);
  const ids = await createTestUsers(
    ctx.sql,
    [
      { username: leadA, role: 'TEAM_LEADER' },
      { username: leadB, role: 'TEAM_LEADER' },
      { username: viewer, role: 'VIEWER' },
    ],
    await hashPassword(PASSWORD),
  );
  userA = ids.get(leadA)!;
  userB = ids.get(leadB)!;
  await ctx.sql`update "Users" set "BookingEmployeeRef" = 'T5N-EMP-A' where "Id" = ${userA}`;
  await ctx.sql`update "Users" set "BookingEmployeeRef" = 'T5N-EMP-B' where "Id" = ${userB}`;
  viewerToken = await bearerFor(ctx.http, viewer, PASSWORD);
});

beforeEach(async () => {
  await cleanupBooking(ctx.sql, PREFIX);
  await ctx.sql`update "UserDevices" set "IsRevoked" = true where "UserId" in (${userA}, ${userB})`;
  tokenA = await phoneBearerFor(ctx.http, leadA, PASSWORD);
  tokenB = await phoneBearerFor(ctx.http, leadB, PASSWORD);
  await ctx.sql`delete from "Notifications" where "UserId" in (${userA}, ${userB})`;
  await ctx.sql`delete from "PushTokens" where "UserId" in (${userA}, ${userB})`;
});

afterAll(async () => {
  await cleanupBooking(ctx.sql, PREFIX);
  await dropTestUsers(ctx.sql, [`${USER_PREFIX}%`]);
  await ctx.close();
});

describe('team job notifications', () => {
  it('new team job records one notification for the named leader', async () => {
    const id = await ingest({ jobId: 'T5N-J1', leaderRef: 'T5N-EMP-A', title: 'ติดตั้ง', plannedStartAt: '2097-07-11T02:30:00Z' });
    const rows = await notificationsOf(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ UserId: userA, NotificationType: 1, PushStatus: 1, Title: 'ใบงานใหม่ของทีม', Data: { workOrderId: id } });
    expect(rows[0].Body).toMatch(/ · เริ่ม 11\/07\/2097 09:30$/);
  });

  it('active team leader and named leader both get it', async () => {
    await ingest({ jobId: 'T5N-J2', status: 'IN_PROGRESS', teamRef: 'T5N-TEAM-X', leaderRef: 'T5N-EMP-A', checkInAt: CHECK_IN });
    const id = await ingest({ jobId: 'T5N-J3', teamRef: 'T5N-TEAM-X', leaderRef: 'T5N-EMP-B' });
    expect((await notificationsOf(id)).map((r) => r.UserId)).toEqual([userA, userB].sort((x, y) => (x < y ? -1 : 1)));
  });

  it('reprocessing does not duplicate notifications', async () => {
    const id = await ingest({ jobId: 'T5N-J4', leaderRef: 'T5N-EMP-A', version: 1 });
    await ingest({ jobId: 'T5N-J4', leaderRef: 'T5N-EMP-A', version: 2, title: 'แก้ชื่อ' });
    expect(await notificationsOf(id)).toHaveLength(1);

    const change: WorkOrderChange = {
      workOrderId: BigInt(id),
      status: 6,
      needsReview: false,
      rowVersion: 1,
      teamId: null,
      leaderUserId: userA,
      change: 'created',
    };
    expect(await db.transaction((tx) => new TeamJobNotifier().record(tx, change))).toEqual([]);
  });

  it('a new job is not announced while team leaders may not read notifications', async () => {
    const id = await withGrants(ctx.sql, 'TEAM_LEADER', ['work-orders:read'], () =>
      ingest({ jobId: 'T5N-J9-SILENT', leaderRef: 'T5N-EMP-A' }),
    );
    expect(await notificationsOf(id)).toEqual([]);
  });

  it('job first seen closed is not announced', async () => {
    const id = await ingest({
      jobId: 'T5N-J5',
      status: 'COMPLETED',
      teamRef: 'T5N-TEAM-Y',
      leaderRef: 'T5N-EMP-A',
      checkInAt: CHECK_IN,
      checkOutAt: '2097-07-10T02:30:00Z',
    });
    expect(await notificationsOf(id)).toHaveLength(0);
  });

  it('leaves committed notifications for the sweep when both push delivery mechanisms fail', async () => {
    const add = vi.fn().mockRejectedValue(new Error('queue unavailable'));
    const realtime = {
      moveTeamRoom: () => undefined,
      bus: { to: () => { throw new Error('realtime unavailable'); } },
    } as unknown as RealtimeGateway;
    const processor = bookingProcessor(db, realtime, { add } as unknown as Queue<NotificationPushJob>);
    const [inbox] = await ctx.sql`
      insert into "IntegrationInbox" ("Source", "ExternalEventId", "EventType", "Channel", "Payload", "Status", "Attempts")
      values ('BOOKING', ${`${PREFIX}evt-${randomUUID()}`}, 'job.updated', 1,
        ${JSON.stringify({ eventType: 'job.updated', job: { jobId: 'T5N-J6-OFFLINE', status: 'NEW', version: 1, leaderRef: 'T5N-EMP-B' } })}::jsonb, 1, 0)
      returning "Id"`;

    expect(await processor.process(inbox.Id as bigint, NOW)).toBe('processed');

    const [notification] = await ctx.sql`select "Id", "PushStatus" from "Notifications" where "UserId" = ${userB}`;
    expect(notification.PushStatus).toBe(1);
    expect(add).toHaveBeenCalledWith(NOTIFICATION_PUSH, { notificationId: String(notification.Id) }, {
      jobId: `notification-push-${notification.Id}`,
    });
  });

  it('processor enqueues push and emits notification:new after commit', async () => {
    const add = vi.fn(async () => undefined);
    const recorder = recordingGateway();
    const processor = bookingProcessor(db, recorder.gateway as unknown as RealtimeGateway, { add } as unknown as Queue<NotificationPushJob>);
    const [inbox] = await ctx.sql`
      insert into "IntegrationInbox" ("Source", "ExternalEventId", "EventType", "Channel", "Payload", "Status", "Attempts")
      values ('BOOKING', ${`${PREFIX}evt-${randomUUID()}`}, 'job.updated', 1,
              ${JSON.stringify({ eventType: 'job.updated', job: { jobId: 'T5N-J6', status: 'NEW', version: 1, leaderRef: 'T5N-EMP-B' } })}::jsonb, 1, 0)
      returning "Id"`;
    expect(await processor.process(inbox.Id as bigint, NOW)).toBe('processed');

    const [row] = await ctx.sql`select "Id", "Data" from "Notifications" where "UserId" = ${userB}`;
    const notificationId = String(row.Id);
    expect(add).toHaveBeenCalledWith(NOTIFICATION_PUSH, { notificationId }, { jobId: `notification-push-${notificationId}` });
    expect(recorder.emits).toContainEqual([
      `user:${userB}`,
      'notification:new',
      { notificationId, type: 'team-job-created', workOrderId: (row.Data as { workOrderId: string }).workOrderId },
    ]);
  });
});

describe('inbox API', () => {
  it('lists a legacy notification without exposing an invalid work-order ID', async () => {
    await ingest({ jobId: 'T5N-LEGACY', leaderRef: 'T5N-EMP-A' });
    await ctx.sql`update "Notifications" set "Data" = '{"workOrderId":true}'::jsonb where "UserId" = ${userA}`;

    const list = await get('/api/notifications', tokenA);

    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ total: 1, data: [{ data: {} }] });
    expect(list.body.data[0].data).toEqual({});
  });

  it('lists a read notification of a type this version does not know as a team job', async () => {
    await ctx.sql`
      insert into "Notifications" ("UserId", "NotificationType", "Title", "Body", "Data", "ReadAt")
      values (${userA}, 9, 'ใบงานใหม่ของทีม', 'WO-209707-00009', ${ctx.sql.json({ workOrderId: 42 })}, now())`;

    const list = await get('/api/notifications', tokenA);

    expect(list.status).toBe(200);
    expect(list.body.data).toEqual([
      expect.objectContaining({ type: 'team-job-created', data: { workOrderId: '42' }, readAt: expect.any(String) }),
    ]);
  });

  it('list, unreadOnly, unread-count, read and read-all', async () => {
    const first = await ingest({ jobId: 'T5N-J7', leaderRef: 'T5N-EMP-A' });
    const second = await ingest({ jobId: 'T5N-J8', leaderRef: 'T5N-EMP-A' });

    const list = await get('/api/notifications', tokenA);
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ page: 1, pageSize: 20, total: 2 });
    expect(list.body.data.map((n: { data: { workOrderId: string } }) => n.data.workOrderId)).toEqual([second, first]);
    expect(list.body.data[0]).toEqual({
      id: expect.any(String),
      type: 'team-job-created',
      title: 'ใบงานใหม่ของทีม',
      body: expect.any(String),
      data: { workOrderId: second },
      readAt: null,
      createdAt: expect.any(String),
    });
    expect((await get('/api/notifications/unread-count', tokenA)).body).toEqual({ count: 2 });

    const id = list.body.data[1].id as string;
    const read = await ctx.http.patch(`/api/notifications/${id}/read`).set('Authorization', tokenA);
    expect(read.status).toBe(200);
    expect(read.body).toEqual({ id, readAt: expect.any(String) });
    const again = await ctx.http.patch(`/api/notifications/${id}/read`).set('Authorization', tokenA);
    expect(again.body).toEqual(read.body);

    const unread = await get('/api/notifications?unreadOnly=true', tokenA);
    expect(unread.body.data.map((n: { id: string }) => n.id)).toEqual([list.body.data[0].id]);
    expect((await get('/api/notifications/unread-count', tokenA)).body).toEqual({ count: 1 });

    const all = await ctx.http.post('/api/notifications/read-all').set('Authorization', tokenA);
    expect([all.status, all.body]).toEqual([200, { updated: 1 }]);
    expect((await get('/api/notifications/unread-count', tokenA)).body).toEqual({ count: 0 });
  });

  it("other user's notification is 404", async () => {
    await ingest({ jobId: 'T5N-J9', leaderRef: 'T5N-EMP-A' });
    const [row] = await ctx.sql`select "Id" from "Notifications" where "UserId" = ${userA}`;
    for (const id of [String(row.Id), 'abc']) {
      const r = await ctx.http.patch(`/api/notifications/${id}/read`).set('Authorization', tokenB);
      expect([r.status, r.body.code]).toEqual([404, 'NOTIFICATION_NOT_FOUND']);
    }
  });

  it('viewer sees an empty list', async () => {
    await ingest({ jobId: 'T5N-J10', leaderRef: 'T5N-EMP-A' });
    const r = await get('/api/notifications', viewerToken);
    expect([r.status, r.body.data, r.body.total]).toEqual([200, [], 0]);
  });

  it('pageSize above 100 is 400', async () => {
    expect((await get('/api/notifications?pageSize=101', tokenA)).status).toBe(400);
  });

  it('read and read-all are audited', async () => {
    await ingest({ jobId: 'T5N-J11', leaderRef: 'T5N-EMP-A' });
    const [row] = await ctx.sql`select "Id" from "Notifications" where "UserId" = ${userA}`;
    const [{ last }] = await ctx.sql`select coalesce(max("Id"), 0) as last from "AuditLogs"`;
    await ctx.http.patch(`/api/notifications/${row.Id}/read`).set('Authorization', tokenA);
    await ctx.http.post('/api/notifications/read-all').set('Authorization', tokenA);
    await vi.waitFor(async () => {
      const rows = await ctx.sql`
        select "Action" from "AuditLogs" where "Id" > ${last} and "ActorUsername" = ${leadA} order by "Id"`;
      expect(rows.map((r) => r.Action)).toEqual(['READ_NOTIFICATION', 'READ_ALL_NOTIFICATIONS']);
    });
  });
});

describe('push tokens', () => {
  it('register needs an active own device', async () => {
    const a = await mobileLogin(leadA);
    const b = await mobileLogin(leadB);
    const foreign = await ctx.http
      .post('/api/notifications/push-tokens')
      .set('Authorization', a.bearer)
      .send({ token: pushToken(), platform: 1, installationId: b.installationId });
    expect([foreign.status, foreign.body.code]).toEqual([404, 'USER_DEVICE_NOT_FOUND']);

    await ctx.sql`update "UserDevices" set "IsRevoked" = true where "Id" = ${a.deviceId}`;
    const sibling = await mobileLogin(leadA);
    const revoked = await ctx.http
      .post('/api/notifications/push-tokens')
      .set('Authorization', sibling.bearer)
      .send({ token: pushToken(), platform: 1, installationId: a.installationId });
    expect([revoked.status, revoked.body.code]).toEqual([404, 'USER_DEVICE_NOT_FOUND']);
    const fromRevoked = await ctx.http
      .post('/api/notifications/push-tokens')
      .set('Authorization', a.bearer)
      .send({ token: pushToken(), platform: 1, installationId: a.installationId });
    expect([fromRevoked.status, fromRevoked.body.code]).toEqual([401, 'DEVICE_REVOKED']);
  });

  it('register returns the token row and validates the body', async () => {
    const a = await mobileLogin(leadA);
    const r = await ctx.http
      .post('/api/notifications/push-tokens')
      .set('Authorization', a.bearer)
      .send({ token: pushToken(), platform: 2, installationId: a.installationId.toUpperCase() });
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ id: expect.any(String), platform: 2, userDeviceId: a.deviceId, createdAt: expect.any(String) });

    const short = await ctx.http
      .post('/api/notifications/push-tokens')
      .set('Authorization', a.bearer)
      .send({ token: 'short', platform: 1, installationId: a.installationId });
    expect(short.status).toBe(400);
  });

  it('same token moves to the new owner', async () => {
    const a = await mobileLogin(leadA);
    const b = await mobileLogin(leadB);
    const token = pushToken();
    await ctx.http.post('/api/notifications/push-tokens').set('Authorization', a.bearer).send({ token, platform: 1, installationId: a.installationId });
    await ctx.sql`update "PushTokens" set "IsRevoked" = true, "FailureCount" = 3 where "Token" = ${token}`;

    const moved = await ctx.http
      .post('/api/notifications/push-tokens')
      .set('Authorization', b.bearer)
      .send({ token, platform: 2, installationId: b.installationId });
    expect(moved.status).toBe(201);
    const [row] = await ctx.sql`select "UserId", "UserDeviceId", "Platform", "IsRevoked", "FailureCount" from "PushTokens" where "Token" = ${token}`;
    expect(row).toEqual({ UserId: userB, UserDeviceId: BigInt(b.deviceId), Platform: 2, IsRevoked: false, FailureCount: 0 });
    expect((await get('/api/notifications/push-tokens', a.bearer)).body.data).toEqual([]);
  });

  it('delete own token by id keeps the token out of the audit log', async () => {
    const a = await mobileLogin(leadA);
    const token = pushToken();
    const registered = await ctx.http
      .post('/api/notifications/push-tokens')
      .set('Authorization', a.bearer)
      .send({ token, platform: 1, installationId: a.installationId });
    const [{ last }] = await ctx.sql`select coalesce(max("Id"), 0) as last from "AuditLogs"`;

    const r = await ctx.http.delete(`/api/notifications/push-tokens/${registered.body.id}`).set('Authorization', a.bearer);
    expect(r.status).toBe(204);
    const [row] = await ctx.sql`select "IsRevoked" from "PushTokens" where "Token" = ${token}`;
    expect(row.IsRevoked).toBe(true);
    await vi.waitFor(async () => {
      const [audit] = await ctx.sql`
        select "RequestPath", "ResourceId" from "AuditLogs"
        where "Id" > ${last} and "Action" = 'REVOKE_PUSH_TOKEN' and "ActorUsername" = ${leadA}`;
      expect(audit).toEqual({ RequestPath: `/api/notifications/push-tokens/${registered.body.id}`, ResourceId: BigInt(registered.body.id) });
    });
  });

  it("delete other's token is 404", async () => {
    const a = await mobileLogin(leadA);
    const token = pushToken();
    const registered = await ctx.http
      .post('/api/notifications/push-tokens')
      .set('Authorization', a.bearer)
      .send({ token, platform: 1, installationId: a.installationId });
    const r = await ctx.http.delete(`/api/notifications/push-tokens/${registered.body.id}`).set('Authorization', tokenB);
    expect([r.status, r.body.code]).toEqual([404, 'PUSH_TOKEN_NOT_FOUND']);
    const [row] = await ctx.sql`select "IsRevoked" from "PushTokens" where "Token" = ${token}`;
    expect(row.IsRevoked).toBe(false);
  });

  it('delete with a token string or a bad id is 404', async () => {
    const a = await mobileLogin(leadA);
    const token = pushToken();
    await ctx.http.post('/api/notifications/push-tokens').set('Authorization', a.bearer).send({ token, platform: 1, installationId: a.installationId });
    for (const id of [encodeURIComponent(token), 'abc', '99999999999999999999']) {
      const r = await ctx.http.delete(`/api/notifications/push-tokens/${id}`).set('Authorization', a.bearer);
      expect({ id, status: r.status, code: r.body.code }).toEqual({ id, status: 404, code: 'PUSH_TOKEN_NOT_FOUND' });
    }
    const [row] = await ctx.sql`select "IsRevoked" from "PushTokens" where "Token" = ${token}`;
    expect(row.IsRevoked).toBe(false);
  });

  it('lists a token saved without a device or platform together with its last use', async () => {
    const token = pushToken();
    await ctx.sql`
      insert into "PushTokens" ("UserId", "Token", "LastUsedAt")
      values (${userA}, ${token}, '2097-07-10T03:00:00Z')`;

    const r = await get('/api/notifications/push-tokens', tokenA);

    expect(r.body.data).toEqual([
      expect.objectContaining({ tokenTail: token.slice(-12), platform: null, userDeviceId: null, lastUsedAt: '2097-07-10T03:00:00.000Z' }),
    ]);
  });

  it('list shows tokenTail only', async () => {
    const a = await mobileLogin(leadA);
    const token = pushToken();
    await ctx.http.post('/api/notifications/push-tokens').set('Authorization', a.bearer).send({ token, platform: 1, installationId: a.installationId });
    const r = await get('/api/notifications/push-tokens', a.bearer);
    expect(r.body.data).toEqual([
      {
        id: expect.any(String),
        tokenTail: token.slice(-12),
        platform: 1,
        userDeviceId: a.deviceId,
        isRevoked: false,
        lastUsedAt: null,
        createdAt: expect.any(String),
      },
    ]);
  });
});
