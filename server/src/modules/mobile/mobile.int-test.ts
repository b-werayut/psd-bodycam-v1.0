import type { RedisClientType } from 'redis';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import { DSS_CLIENT, type DssClient } from '../../common/dss/dss-client';
import { deviceStatusCacheKey } from '../../common/redis/cache-key';
import { REDIS_CLIENT } from '../../common/redis/redis.module';
import { SettingsService } from '../../common/settings/settings.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { cleanupBooking, ingestJob } from '../../test/booking-fixtures';
import { bearerFor, bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../test/int-helpers';

const PREFIX = 'T5M-';
const USER_PREFIX = 't5m_';
const PASSWORD = 'Test@12345';
const NOW = new Date('2097-04-10T03:00:00Z');
const CHECK_IN = '2097-04-10T02:00:00Z';
const leadA = `${USER_PREFIX}lead_a`;
const leadB = `${USER_PREFIX}lead_b`;
const operator = `${USER_PREFIX}operator`;

let ctx: HttpContext;
let db: DrizzleDB;
let tokenA: string;
let tokenB: string;
let operatorToken: string;
let leaderA: bigint;
const cams: Record<'one' | 'two' | 'three', bigint> = { one: 0n, two: 0n, three: 0n };

const ingest = (job: Parameters<typeof ingestJob>[3]) => ingestJob(ctx.sql, db, PREFIX, job, NOW);
const get = (path: string, token: string) => ctx.http.get(path).set('Authorization', token);
const dropSessions = () =>
  ctx.sql`delete from "TrackingSessions" where "DeviceId" in (select "Id" from "Devices" where "DeviceCode" like ${PREFIX + '%'})`;
const dropDeviceStates = () =>
  ctx.sql`delete from "DeviceState" where "DeviceId" in (select "Id" from "Devices" where "DeviceCode" like ${PREFIX + '%'})`;
const dropDevices = async () => {
  await dropSessions();
  await dropDeviceStates();
  await ctx.sql`delete from "Devices" where "DeviceCode" like ${PREFIX + '%'}`;
};
const setStreaming = async (value: 'true' | 'false') => {
  await ctx.sql`update "Settings" set "SettingValue" = ${value} where "SettingKey" = 'streaming.enabled'`;
  ctx.app.get(SettingsService).invalidate('streaming.enabled');
};
const FETCHED_AT = new Date('2097-04-10T03:00:05Z');
const dssSays = (online: Record<string, boolean>) =>
  vi.spyOn(ctx.app.get<DssClient>(DSS_CLIENT), 'listDevices').mockResolvedValue({
    devices: Object.entries(online).map(([vendorDeviceId, value]) => ({
      vendorDeviceId,
      deviceName: null,
      vendorType: null,
      model: null,
      serialNo: null,
      online: value,
    })),
    complete: true,
    fetchedAt: FETCHED_AT,
  });
const setStatusCacheSeconds = async (value: string) => {
  await ctx.sql`update "Settings" set "SettingValue" = ${value} where "SettingKey" = 'status.display-cache-seconds'`;
  ctx.app.get(SettingsService).invalidate('status.display-cache-seconds');
};
const clearStatusCache = async () => {
  const redis = ctx.app.get<RedisClientType | null>(REDIS_CLIENT);
  if (redis?.isReady) await redis.del(Object.values(cams).map((id) => deviceStatusCacheKey(id)));
};
const setLeaderGrant = (code: string, granted: boolean) =>
  granted
    ? ctx.sql`
        insert into "RolePermissions" ("RoleId", "PermissionId")
        select r."Id", p."Id" from "Roles" r join "Permissions" p on p."Code" = ${code}
        where r."Code" = 'TEAM_LEADER' on conflict do nothing`
    : ctx.sql`
        delete from "RolePermissions"
        where "RoleId" = (select "Id" from "Roles" where "Code" = 'TEAM_LEADER')
          and "PermissionId" = (select "Id" from "Permissions" where "Code" = ${code})`;
const closeAt = (workOrderId: string, status: 2 | 3, daysAgo: number) =>
  ctx.sql`update "WorkOrders" set "Status" = ${status}, "ClosedAt" = now() - make_interval(days => ${daysAgo})
          where "Id" = ${workOrderId}`;

beforeAll(async () => {
  ctx = await bootHttpContext();
  db = ctx.app.get<DrizzleDB>(DRIZZLE);
  await cleanupBooking(ctx.sql, PREFIX);
  await dropDevices();
  const users = await createTestUsers(
    ctx.sql,
    [
      { username: leadA, role: 'TEAM_LEADER' },
      { username: leadB, role: 'TEAM_LEADER' },
      { username: operator, role: 'OPERATOR' },
    ],
    await hashPassword(PASSWORD),
  );
  leaderA = users.get(leadA)!;
  await ctx.sql`update "Users" set "BookingEmployeeRef" = 'T5M-EMP-A' where "Id" = ${leaderA}`;
  await ctx.sql`update "Users" set "BookingEmployeeRef" = 'T5M-EMP-B' where "Id" = ${users.get(leadB)!}`;
  for (const [key, code] of [['one', 'T5M-CAM-1'], ['two', 'T5M-CAM-2'], ['three', 'T5M-CAM-3']] as const) {
    const [row] = await ctx.sql`
      insert into "Devices" ("DeviceCode", "VendorDeviceId", "Name", "Kind")
      values (${code}, ${code}, ${`กล้อง ${code}`}, 1) returning "Id"`;
    cams[key] = row.Id as bigint;
  }
  tokenA = await bearerFor(ctx.http, leadA, PASSWORD);
  tokenB = await bearerFor(ctx.http, leadB, PASSWORD);
  operatorToken = await bearerFor(ctx.http, operator, PASSWORD);
});

beforeEach(async () => {
  await cleanupBooking(ctx.sql, PREFIX);
  await dropSessions();
  await dropDeviceStates();
  await ctx.sql`update "Devices" set "IsDeleted" = false, "Status" = 1, "StreamingEnabled" = true, "VendorMissingSince" = null where "DeviceCode" like ${PREFIX + '%'}`;
  await setStreaming('true');
  await clearStatusCache();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await setStreaming('true');
  await cleanupBooking(ctx.sql, PREFIX);
  await dropTestUsers(ctx.sql, [`${USER_PREFIX}%`]);
  await dropDevices();
  await ctx.close();
});

describe('GET /api/mobile/me', () => {
  it('me without team or jobs', async () => {
    const r = await get('/api/mobile/me', tokenA);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      user: { id: String(leaderA), username: leadA, firstName: expect.any(String), lastName: expect.anything(), employeeRef: 'T5M-EMP-A' },
      team: null,
      cameras: [],
    });
  });

  it('me shows the team and cameras with their status after check-in', async () => {
    dssSays({ 'T5M-CAM-1': true });
    await ingest({
      jobId: 'T5M-J0',
      status: 'IN_PROGRESS',
      teamRef: 'T5M-TEAM-A',
      leaderRef: 'T5M-EMP-A',
      checkInAt: CHECK_IN,
      deviceRefs: ['T5M-CAM-1'],
    });
    const r = await get('/api/mobile/me', tokenA);
    expect(r.body.team).toEqual({ id: expect.any(String), code: 'T5M-TEAM-A', name: expect.any(String) });
    expect(r.body.cameras).toEqual([
      {
        deviceId: String(cams.one),
        deviceCode: 'T5M-CAM-1',
        name: 'กล้อง T5M-CAM-1',
        kind: 1,
        platformState: 'online',
        platformStatusFetchedAt: FETCHED_AT.toISOString(),
        lastPosition: null,
      },
    ]);
  });

  it('me shows the last valid position of each camera', async () => {
    await ingest({ jobId: 'T5M-J0D', leaderRef: 'T5M-EMP-A', deviceRefs: ['T5M-CAM-1', 'T5M-CAM-2', 'T5M-CAM-3'] });
    await ctx.sql`
      insert into "DeviceState" ("DeviceId", "LastFixAt", "LastLat", "LastLng", "LastSpeedKph", "LastHeading", "LastFixValid")
      values (${cams.one}, '2097-04-10T02:59:30Z', 13.7563, 100.5018, 12.5, 90, true),
             (${cams.two}, null, null, null, null, null, null)`;

    const r = await get('/api/mobile/me', tokenA);
    expect(r.body.cameras.map((c: { deviceCode: string; lastPosition: unknown }) => [c.deviceCode, c.lastPosition])).toEqual([
      ['T5M-CAM-1', { lat: 13.7563, lng: 100.5018, speedKph: 12.5, heading: 90, recordedAt: '2097-04-10T02:59:30.000Z' }],
      ['T5M-CAM-2', null],
      ['T5M-CAM-3', null],
    ]);
  });

  it('last position is null without tracking:view', async () => {
    await ingest({ jobId: 'T5M-J0E', leaderRef: 'T5M-EMP-A', deviceRefs: ['T5M-CAM-1'] });
    await ctx.sql`
      insert into "DeviceState" ("DeviceId", "LastFixAt", "LastLat", "LastLng", "LastFixValid")
      values (${cams.one}, '2097-04-10T02:59:30Z', 13.7563, 100.5018, true)`;
    await setLeaderGrant('tracking:view', false);
    try {
      const token = await bearerFor(ctx.http, leadA, PASSWORD);
      const r = await get('/api/mobile/me', token);
      expect(r.body.cameras).toMatchObject([{ deviceCode: 'T5M-CAM-1', lastPosition: null }]);
    } finally {
      await setLeaderGrant('tracking:view', true);
    }
  });

  it('camera status falls back to the stored state when the camera system is down', async () => {
    await setStatusCacheSeconds('0');
    try {
      vi.spyOn(ctx.app.get<DssClient>(DSS_CLIENT), 'listDevices').mockRejectedValue(new Error('DSS down'));
      await ingest({ jobId: 'T5M-J0B', leaderRef: 'T5M-EMP-A', deviceRefs: ['T5M-CAM-1'] });

      const r = await get('/api/mobile/me', tokenA);
      expect(r.body.cameras).toMatchObject([{ deviceCode: 'T5M-CAM-1', platformState: 'unknown', platformStatusFetchedAt: null }]);
    } finally {
      await setStatusCacheSeconds('10');
    }
  });

  it('camera status is null without devices:read', async () => {
    await ingest({ jobId: 'T5M-J0C', leaderRef: 'T5M-EMP-A', deviceRefs: ['T5M-CAM-1'] });
    await setLeaderGrant('devices:read', false);
    try {
      const spy = vi.spyOn(ctx.app.get<DssClient>(DSS_CLIENT), 'listDevices');
      const token = await bearerFor(ctx.http, leadA, PASSWORD);
      const r = await get('/api/mobile/me', token);
      expect(r.body.cameras).toMatchObject([{ deviceCode: 'T5M-CAM-1', platformState: null, platformStatusFetchedAt: null }]);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      await setLeaderGrant('devices:read', true);
    }
  });
});

describe('GET /api/mobile/jobs', () => {
  it('jobs default lists planned and open of my scope only', async () => {
    const planned = await ingest({
      jobId: 'T5M-J1',
      leaderRef: 'T5M-EMP-A',
      title: 'งานวางแผน',
      plannedStartAt: '2097-04-11T01:00:00Z',
      site: { name: 'คลัง A', address: 'บางนา' },
      deviceRefs: ['T5M-CAM-2', 'T5M-UNKNOWN'],
    });
    const open = await ingest({
      jobId: 'T5M-J2',
      status: 'IN_PROGRESS',
      teamRef: 'T5M-TEAM-A',
      leaderRef: 'T5M-EMP-A',
      checkInAt: CHECK_IN,
      deviceRefs: ['T5M-CAM-1'],
    });
    await ingest({ jobId: 'T5M-J3', leaderRef: 'T5M-EMP-B', deviceRefs: ['T5M-CAM-3'] });

    const r = await get('/api/mobile/jobs', tokenA);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ page: 1, pageSize: 20, total: 2 });
    expect(r.body.data.map((j: { workOrderId: string }) => j.workOrderId)).toEqual([open, planned]);
    expect(r.body.data[1]).toEqual({
      workOrderId: planned,
      workOrderNo: expect.stringMatching(/^WO-\d{6}-\d{5}$/),
      status: 6,
      title: expect.any(String),
      externalJobNo: null,
      doNo: null,
      shNo: null,
      plannedStartAt: '2097-04-11T01:00:00.000Z',
      plannedEndAt: null,
      checkInAt: null,
      checkOutAt: null,
      site: { name: 'คลัง A', address: 'บางนา' },
      cameras: [{ deviceId: String(cams.two), deviceCode: 'T5M-CAM-2', name: 'กล้อง T5M-CAM-2' }],
    });
    expect(r.body.data[0].site).toBeNull();

    const other = await get('/api/mobile/jobs', tokenB);
    expect(other.body.data.map((j: { workOrderNo: string; cameras: { deviceCode: string }[] }) => j.cameras[0].deviceCode)).toEqual(['T5M-CAM-3']);
  });

  it('status filter planned and open', async () => {
    const planned = await ingest({ jobId: 'T5M-J4', leaderRef: 'T5M-EMP-A' });
    const open = await ingest({
      jobId: 'T5M-J5',
      status: 'IN_PROGRESS',
      teamRef: 'T5M-TEAM-A',
      leaderRef: 'T5M-EMP-A',
      checkInAt: CHECK_IN,
    });
    const ids = async (status: string) =>
      (await get(`/api/mobile/jobs?status=${status}`, tokenA)).body.data.map((j: { workOrderId: string }) => j.workOrderId);
    expect(await ids('planned')).toEqual([planned]);
    expect(await ids('open')).toEqual([open]);
  });

  it('recent lists closed and cancelled within 7 days', async () => {
    const closed = await ingest({ jobId: 'T5M-J6', leaderRef: 'T5M-EMP-A' });
    const cancelled = await ingest({ jobId: 'T5M-J7', leaderRef: 'T5M-EMP-A' });
    const old = await ingest({ jobId: 'T5M-J8', leaderRef: 'T5M-EMP-A' });
    await ingest({ jobId: 'T5M-J9', leaderRef: 'T5M-EMP-A' });
    await closeAt(closed, 2, 1);
    await closeAt(cancelled, 3, 2);
    await closeAt(old, 2, 8);

    const r = await get('/api/mobile/jobs?status=recent', tokenA);
    expect(r.body.data.map((j: { workOrderId: string }) => j.workOrderId)).toEqual([closed, cancelled]);
    expect(r.body.total).toBe(2);
  });

  it('pageSize above 100 is 400', async () => {
    expect((await get('/api/mobile/jobs?pageSize=101', tokenA)).status).toBe(400);
    expect((await get('/api/mobile/jobs?status=done', tokenA)).status).toBe(400);
  });
});

describe('GET /api/mobile/jobs/:id', () => {
  it('job detail of another team is 404 NOT_FOUND', async () => {
    const theirs = await ingest({ jobId: 'T5M-J10', leaderRef: 'T5M-EMP-B' });
    const r = await get(`/api/mobile/jobs/${theirs}`, tokenA);
    expect([r.status, r.body.code]).toEqual([404, 'NOT_FOUND']);
  });

  it('bad id is 404', async () => {
    for (const id of ['abc', '99999999999999']) {
      const r = await get(`/api/mobile/jobs/${id}`, tokenA);
      expect([r.status, r.body.code]).toEqual([404, 'NOT_FOUND']);
    }
  });

  it('job detail shows booking without raw and cameras with status and viewLive', async () => {
    dssSays({ 'T5M-CAM-1': false });
    const id = await ingest({
      jobId: 'T5M-J11',
      status: 'IN_PROGRESS',
      teamRef: 'T5M-TEAM-A',
      leaderRef: 'T5M-EMP-A',
      checkInAt: CHECK_IN,
      doNo: 'DO-T5M',
      deviceRefs: ['T5M-CAM-1'],
    });
    await ctx.sql`
      insert into "TrackingSessions" ("DeviceId", "StartedAt", "EndedAt", "MatchState", "WorkOrderId")
      values (${cams.one}, now() - interval '2 hours', now() - interval '1 hour', 1, ${id})`;

    const r = await get(`/api/mobile/jobs/${id}`, tokenA);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      workOrderId: id,
      status: 1,
      booking: { externalJobId: 'T5M-J11', doNo: 'DO-T5M', checkInAt: '2097-04-10T02:00:00.000Z', detail: true },
      team: { code: 'T5M-TEAM-A' },
      leader: { id: String(leaderA), name: expect.any(String) },
      cameras: [
        {
          deviceId: String(cams.one),
          deviceCode: 'T5M-CAM-1',
          name: 'กล้อง T5M-CAM-1',
          kind: 1,
          platformState: 'offline',
          platformStatusFetchedAt: FETCHED_AT.toISOString(),
          availableActions: ['viewLive'],
        },
      ],
      sessions: [{ deviceCode: 'T5M-CAM-1', startedAt: expect.any(String), endedAt: expect.any(String) }],
    });
    expect(r.body.booking.raw).toBeUndefined();
    expect(Object.keys(r.body.cameras[0]).sort()).toEqual([
      'availableActions',
      'deviceCode',
      'deviceId',
      'kind',
      'name',
      'platformState',
      'platformStatusFetchedAt',
    ]);
  });

  it('viewLive hidden when streaming disabled or camera retired or camera in other team open job', async () => {
    const mine = await ingest({ jobId: 'T5M-J12', leaderRef: 'T5M-EMP-A', deviceRefs: ['T5M-CAM-1', 'T5M-CAM-2', 'T5M-CAM-3'] });
    await ingest({
      jobId: 'T5M-J13',
      status: 'IN_PROGRESS',
      teamRef: 'T5M-TEAM-B',
      leaderRef: 'T5M-EMP-B',
      checkInAt: CHECK_IN,
      deviceRefs: ['T5M-CAM-2'],
    });
    await ctx.sql`update "Devices" set "Status" = 4 where "Id" = ${cams.three}`;
    const actions = async () =>
      Object.fromEntries(
        (await get(`/api/mobile/jobs/${mine}`, tokenA)).body.cameras.map((c: { deviceCode: string; availableActions: string[] }) => [
          c.deviceCode,
          c.availableActions,
        ]),
      );

    expect(await actions()).toEqual({ 'T5M-CAM-1': ['viewLive'], 'T5M-CAM-2': [], 'T5M-CAM-3': [] });

    await ctx.sql`update "Devices" set "StreamingEnabled" = false where "Id" = ${cams.one}`;
    expect((await actions())['T5M-CAM-1']).toEqual([]);

    await ctx.sql`update "Devices" set "StreamingEnabled" = true where "Id" = ${cams.one}`;
    await setStreaming('false');
    expect((await actions())['T5M-CAM-1']).toEqual([]);
  });

  it('job detail without booking:read shows only the booking summary', async () => {
    const id = await ingest({ jobId: 'T5M-J15', leaderRef: 'T5M-EMP-A', doNo: 'DO-T5M-S' });
    await setLeaderGrant('booking:read', false);
    try {
      const token = await bearerFor(ctx.http, leadA, PASSWORD);
      const r = await get(`/api/mobile/jobs/${id}`, token);
      expect(r.status).toBe(200);
      expect(r.body.booking).toEqual({
        id: expect.any(String),
        externalJobNo: null,
        doNo: 'DO-T5M-S',
        shNo: null,
        plannedStartAt: null,
        plannedEndAt: null,
        siteName: null,
        detail: false,
      });
    } finally {
      await setLeaderGrant('booking:read', true);
    }
  });

  it('a team job without a leader or camera refs shows neither', async () => {
    const id = await ingest({
      jobId: 'T5M-J16',
      status: 'IN_PROGRESS',
      teamRef: 'T5M-TEAM-A',
      leaderRef: 'T5M-EMP-A',
      checkInAt: CHECK_IN,
      deviceRefs: ['T5M-CAM-1'],
    });
    await ctx.sql`update "WorkOrders" set "LeaderUserId" = null where "Id" = ${id}`;
    await ctx.sql`update "BookingJobs" set "DeviceRefs" = null where "ExternalJobId" = 'T5M-J16'`;

    const detail = await get(`/api/mobile/jobs/${id}`, tokenA);
    expect(detail.body).toMatchObject({ workOrderId: id, team: { code: 'T5M-TEAM-A' }, leader: null, cameras: [] });
    const list = await get('/api/mobile/jobs', tokenA);
    expect(list.body.data).toMatchObject([{ workOrderId: id, cameras: [] }]);
    const me = await get('/api/mobile/me', tokenA);
    expect(me.body).toMatchObject({ team: { code: 'T5M-TEAM-A' }, cameras: [] });
  });

  it('job detail writes VIEW_WORK_ORDER audit', async () => {
    const id = await ingest({ jobId: 'T5M-J14', leaderRef: 'T5M-EMP-A' });
    const [{ last }] = await ctx.sql`select coalesce(max("Id"), 0) as last from "AuditLogs"`;
    await get(`/api/mobile/jobs/${id}`, tokenA);
    await vi.waitFor(async () => {
      const rows = await ctx.sql`
        select "ResourceType", "ResourceId" from "AuditLogs"
        where "Id" > ${last} and "ActorUsername" = ${leadA} and "Action" = 'VIEW_WORK_ORDER'`;
      expect(rows.map((r) => [r.ResourceType, String(r.ResourceId)])).toEqual([['WorkOrders', id]]);
    });
  });
});

describe('cameras missing from DSS', () => {
  const openJob = () =>
    ingest({
      jobId: 'T5M-J40',
      status: 'IN_PROGRESS',
      teamRef: 'T5M-TEAM-A',
      leaderRef: 'T5M-EMP-A',
      checkInAt: CHECK_IN,
      deviceRefs: ['T5M-CAM-1', 'T5M-CAM-2'],
    });
  const deviceIdsOf = (cameras: { deviceId: string }[]) => cameras.map((c) => c.deviceId);

  it('hides a missing camera from /mobile/me and job cameras', async () => {
    const id = await openJob();
    await ctx.sql`
      insert into "TrackingSessions" ("DeviceId", "StartedAt", "EndedAt", "MatchState", "WorkOrderId")
      values (${cams.one}, now() - interval '4 hours', now() - interval '3 hours', 1, ${id}),
             (${cams.two}, now() - interval '2 hours', now() - interval '1 hour', 1, ${id})`;
    await ctx.sql`update "Devices" set "VendorMissingSince" = now() where "Id" = ${cams.two}`;

    expect(deviceIdsOf((await get('/api/mobile/me', tokenA)).body.cameras)).toEqual([String(cams.one)]);
    const detail = await get(`/api/mobile/jobs/${id}`, tokenA);
    expect(deviceIdsOf(detail.body.cameras)).toEqual([String(cams.one)]);
    expect(detail.body.booking).toMatchObject({ detail: true, deviceRefs: ['T5M-CAM-1'] });
    expect(detail.body.sessions.map((s: { deviceCode: string }) => s.deviceCode)).toEqual(['T5M-CAM-1']);
    const list = await get('/api/mobile/jobs', tokenA);
    const row = list.body.data.find((j: { workOrderId: string }) => j.workOrderId === id);
    expect(deviceIdsOf(row.cameras)).toEqual([String(cams.one)]);
    const live = await ctx.http.post('/api/streams/live').set('Authorization', tokenA).send({ deviceCode: 'T5M-CAM-2' });
    expect([live.status, live.body.code]).toEqual([404, 'DEVICE_NOT_FOUND']);
  });

  it('still hides a missing camera when TEAM_LEADER is granted org:manage', async () => {
    await openJob();
    await ctx.sql`update "Devices" set "VendorMissingSince" = now() where "Id" = ${cams.two}`;
    await setLeaderGrant('org:manage', true);
    try {
      const token = await bearerFor(ctx.http, leadA, PASSWORD);
      expect(deviceIdsOf((await get('/api/mobile/me', token)).body.cameras)).toEqual([String(cams.one)]);
    } finally {
      await setLeaderGrant('org:manage', false);
    }
  });
});

describe('mobile routes for other roles', () => {
  it('operator gets 403 on mobile routes', async () => {
    for (const path of ['/api/mobile/me', '/api/mobile/jobs', '/api/mobile/jobs/1']) {
      const r = await get(path, operatorToken);
      expect([path, r.status, r.body.code]).toEqual([path, 403, 'FORBIDDEN']);
    }
  });
});
