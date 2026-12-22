import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../../common/auth/password';
import {
  bearerFor,
  bootHttpContext,
  createTestUsers,
  dropTestUsers,
  resetDevices,
  type HttpContext,
} from '../../test/int-helpers';
import { DeviceStatusDisplayService } from '../devices/device-status-display.service';
import { DashboardService } from './dashboard.service';
import { bangkokDayStart } from './usage-by-day';

const PREFIX = 'T9D-';
const USER_PREFIX = 't9d_';
const PASSWORD = 'Test@12345';

let ctx: HttpContext;
let viewer: string;
let teamLeader: string;
let admin: string;
let display: DeviceStatusDisplayService;

const DAY_MS = 24 * 3600 * 1000;

const dbNow = async (): Promise<Date> => {
  const [row] = await ctx.sql`select now() as "now"`;
  return new Date(row.now as string);
};

const addDevice = async (code: string, status = 1, isDeleted = false): Promise<bigint> => {
  const [row] = await ctx.sql`
    insert into "Devices" ("DeviceCode", "VendorDeviceId", "Name", "Kind", "Status", "IsDeleted")
    values (${code}, ${code}, ${`name ${code}`}, 1, ${status}, ${isDeleted})
    returning "Id"`;
  return row.Id as bigint;
};

const addSession = async (
  deviceId: bigint,
  startedAt: Date,
  endedAt: Date | null,
  idle = false,
): Promise<bigint> => {
  const [row] = await ctx.sql`
    insert into "TrackingSessions" ("DeviceId", "StartedAt", "EndedAt", "MatchState", "Classification")
    values (${deviceId}, ${startedAt}, ${endedAt}, ${idle ? 4 : 2}, ${idle ? 1 : null})
    returning "Id"`;
  return row.Id as bigint;
};

let jobSeq = 0;
const addWorkOrder = async (status: number, opts: { plannedStartAt?: Date | null; closedAt?: Date | null }) => {
  const key = `${PREFIX}${Date.now()}-${++jobSeq}`;
  const [job] = await ctx.sql`
    insert into "BookingJobs" ("ExternalJobId", "Status", "Raw", "PayloadHash", "PlannedStartAt")
    values (${key}, 1, '{}'::jsonb, ${'0'.repeat(64)}, ${opts.plannedStartAt ?? null})
    returning "Id"`;
  await ctx.sql`
    insert into "WorkOrders" ("WorkOrderNo", "Title", "Status", "BookingJobId", "ClosedAt")
    values (${key}, ${key}, ${status}, ${job.Id}, ${opts.closedAt ?? null})`;
};

const cleanupWorkOrders = async () => {
  await ctx.sql`
    delete from "WorkOrders" where "BookingJobId" in (select "Id" from "BookingJobs" where "ExternalJobId" like ${PREFIX + '%'})`;
  await ctx.sql`delete from "BookingJobs" where "ExternalJobId" like ${PREFIX + '%'}`;
};

const overview = (auth = viewer) => ctx.http.get('/api/dashboard/overview').set('Authorization', auth);

const stubStatuses = (states: Record<string, 'online' | 'offline'>) =>
  vi.spyOn(display, 'statuses').mockImplementation(async (devices) => {
    const out = new Map<string, { platformState: 'online' | 'offline' | 'unknown'; platformStatusFetchedAt: string | null }>();
    for (const d of devices) {
      const state = states[d.vendorDeviceId];
      if (state) out.set(String(d.id), { platformState: state, platformStatusFetchedAt: null });
    }
    return out;
  });

beforeAll(async () => {
  ctx = await bootHttpContext();
  display = ctx.app.get(DeviceStatusDisplayService);
  await cleanupWorkOrders();
  const hash = await hashPassword(PASSWORD);
  await createTestUsers(
    ctx.sql,
    [
      { username: `${USER_PREFIX}viewer`, role: 'VIEWER' },
      { username: `${USER_PREFIX}leader`, role: 'TEAM_LEADER' },
      { username: `${USER_PREFIX}admin`, role: 'ADMIN' },
    ],
    hash,
  );
  viewer = await bearerFor(ctx.http, `${USER_PREFIX}viewer`, PASSWORD);
  teamLeader = await bearerFor(ctx.http, `${USER_PREFIX}leader`, PASSWORD);
  admin = await bearerFor(ctx.http, `${USER_PREFIX}admin`, PASSWORD);
});

beforeEach(async () => {
  ctx.app.get(DashboardService).clearCache();
  await resetDevices(ctx.sql);
  await cleanupWorkOrders();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await resetDevices(ctx.sql);
  await cleanupWorkOrders();
  await dropTestUsers(ctx.sql, [`${USER_PREFIX}%`]);
  await ctx.close();
});

describe('GET /api/dashboard/overview', () => {
  it('counts cameras by display state, excluding deleted and retired', async () => {
    await addDevice(`${PREFIX}ON`);
    await addDevice(`${PREFIX}OFF`);
    await addDevice(`${PREFIX}UNK`);
    await addDevice(`${PREFIX}RET`, 4);
    await addDevice(`${PREFIX}DEL`, 1, true);
    stubStatuses({ [`${PREFIX}ON`]: 'online', [`${PREFIX}OFF`]: 'offline', [`${PREFIX}RET`]: 'online', [`${PREFIX}DEL`]: 'online' });

    const r = await overview();

    expect(r.status).toBe(200);
    expect(r.body.cameras).toEqual({ total: 3, online: 1, offline: 1, unknown: 1 });
  });

  it('lists open sessions oldest first with device code, name, platform state and idleOrCharging', async () => {
    const now = await dbNow();
    const a = await addDevice(`${PREFIX}A`);
    const b = await addDevice(`${PREFIX}B`);
    const c = await addDevice(`${PREFIX}C`);
    const deleted = await addDevice(`${PREFIX}D`, 1, true);
    const sb = await addSession(b, new Date(now.getTime() - 3 * 3600_000), null, true);
    const sa = await addSession(a, new Date(now.getTime() - 1 * 3600_000), null);
    await addSession(c, new Date(now.getTime() - 5 * 3600_000), new Date(now.getTime() - 4 * 3600_000));
    await addSession(deleted, new Date(now.getTime() - 2 * 3600_000), null);
    stubStatuses({ [`${PREFIX}A`]: 'online', [`${PREFIX}B`]: 'offline' });

    const r = await overview();

    expect(r.status).toBe(200);
    expect(r.body.activeSessions).toHaveLength(2);
    expect(r.body.activeSessions[0]).toMatchObject({
      sessionId: String(sb),
      deviceId: String(b),
      deviceCode: `${PREFIX}B`,
      deviceName: `name ${PREFIX}B`,
      platformState: 'offline',
      idleOrCharging: true,
    });
    expect(r.body.activeSessions[1]).toMatchObject({
      sessionId: String(sa),
      deviceCode: `${PREFIX}A`,
      platformState: 'online',
      idleOrCharging: false,
    });
    expect(typeof r.body.activeSessions[0].startedAt).toBe('string');
  });

  it("counts work orders: planned today, open, closed today, cancelled today (yesterday's closed not counted)", async () => {
    const before = (await overview()).body.workOrders;
    const now = await dbNow();
    const todayStart = bangkokDayStart(now);
    const inToday = new Date(todayStart.getTime() + 1000);
    const yesterday = new Date(todayStart.getTime() - 3600_000);
    const tomorrow = new Date(todayStart.getTime() + DAY_MS + 3600_000);

    await addWorkOrder(6, { plannedStartAt: inToday });
    await addWorkOrder(6, { plannedStartAt: tomorrow });
    await addWorkOrder(6, { plannedStartAt: yesterday });
    await addWorkOrder(1, { plannedStartAt: yesterday });
    await addWorkOrder(1, {});
    await addWorkOrder(2, { closedAt: inToday });
    await addWorkOrder(2, { closedAt: yesterday });
    await addWorkOrder(3, { closedAt: inToday });
    await addWorkOrder(3, { closedAt: yesterday });

    ctx.app.get(DashboardService).clearCache();
    const after = (await overview()).body.workOrders;

    expect(after).toEqual({
      planned: before.planned + 1,
      open: before.open + 2,
      closedToday: before.closedToday + 1,
      cancelledToday: before.cancelledToday + 1,
    });
  });

  it('usage: 7 days oldest first, today last, excludes idle-or-charging, top cameras max 5', async () => {
    const now = await dbNow();
    const ids: bigint[] = [];
    for (let i = 1; i <= 6; i += 1) {
      const id = await addDevice(`${PREFIX}U${i}`);
      ids.push(id);
      const end = new Date(now.getTime() - 3 * DAY_MS);
      await addSession(id, new Date(end.getTime() - i * 3600_000), end);
    }
    const idleDevice = await addDevice(`${PREFIX}IDLE`);
    const idleEnd = new Date(now.getTime() - 2 * DAY_MS);
    await addSession(idleDevice, new Date(idleEnd.getTime() - 10 * 3600_000), idleEnd, true);

    const r = await overview();

    expect(r.status).toBe(200);
    const { days, topCameras } = r.body.usage;
    expect(days).toHaveLength(7);
    const dates = days.map((d: { date: string }) => d.date);
    expect([...dates].sort()).toEqual(dates);
    expect(dates[6]).toBe(new Date(bangkokDayStart(now).getTime() + 7 * 3600_000).toISOString().slice(0, 10));
    const totalSeconds = days.reduce((sum: number, d: { usageSeconds: number }) => sum + d.usageSeconds, 0);
    expect(totalSeconds).toBe((1 + 2 + 3 + 4 + 5 + 6) * 3600);
    expect(topCameras).toHaveLength(5);
    expect(r.body.usage.totalSessions).toBe(6);
    expect(topCameras.map((t: { deviceCode: string }) => t.deviceCode)).toEqual([
      `${PREFIX}U6`,
      `${PREFIX}U5`,
      `${PREFIX}U4`,
      `${PREFIX}U3`,
      `${PREFIX}U2`,
    ]);
    expect(topCameras[0]).toMatchObject({ deviceId: String(ids[5]), usageSeconds: 6 * 3600 });
    expect(topCameras[0].sessions).toBe(1);
    expect(topCameras.some((t: { deviceCode: string }) => t.deviceCode === `${PREFIX}IDLE`)).toBe(false);
  });

  it('leaves cameras missing from DSS out of every count', async () => {
    const now = await dbNow();
    const shown = await addDevice(`${PREFIX}SHOWN`);
    const hidden = await addDevice(`${PREFIX}HIDDEN`);
    await ctx.sql`update "Devices" set "VendorMissingSince" = now() where "Id" = ${hidden}`;
    await addSession(shown, new Date(now.getTime() - 2 * 3600_000), new Date(now.getTime() - 3600_000));
    await addSession(hidden, new Date(now.getTime() - 5 * 3600_000), new Date(now.getTime() - 4 * 3600_000));
    await addSession(hidden, new Date(now.getTime() - 1800_000), null);
    stubStatuses({ [`${PREFIX}SHOWN`]: 'online', [`${PREFIX}HIDDEN`]: 'online' });

    const r = await overview(admin);

    expect(r.status).toBe(200);
    expect(r.body.cameras).toEqual({ total: 1, online: 1, offline: 0, unknown: 0 });
    expect(r.body.activeSessions).toEqual([]);
    const { days, topCameras } = r.body.usage;
    expect(days.reduce((sum: number, d: { usageSeconds: number }) => sum + d.usageSeconds, 0)).toBe(3600);
    expect(Math.max(...days.map((d: { camerasUsed: number }) => d.camerasUsed))).toBe(1);
    expect(topCameras.map((t: { deviceCode: string }) => t.deviceCode)).toEqual([`${PREFIX}SHOWN`]);
  });

  it('a session crossing Bangkok midnight counts as one session per camera in topCameras', async () => {
    const now = await dbNow();
    const boundary = new Date(bangkokDayStart(now).getTime() - DAY_MS);
    const id = await addDevice(`${PREFIX}X1`);
    await addSession(id, new Date(boundary.getTime() - 30 * 60_000), new Date(boundary.getTime() + 30 * 60_000));

    const r = await overview();

    expect(r.status).toBe(200);
    const top = r.body.usage.topCameras.find((t: { deviceCode: string }) => t.deviceCode === `${PREFIX}X1`);
    expect(top).toMatchObject({ usageSeconds: 3600, sessions: 1 });
    const daysWithSession = r.body.usage.days.filter((d: { sessions: number }) => d.sessions > 0);
    expect(daysWithSession).toHaveLength(2);
  });

  it('Review Focus 3: when the display-status lookup fails, cameras count as unknown and the endpoint still returns 200', async () => {
    await addDevice(`${PREFIX}F1`);
    await addDevice(`${PREFIX}F2`);
    vi.spyOn(display, 'statuses').mockRejectedValue(new Error('boom'));

    const r = await overview();

    expect(r.status).toBe(200);
    expect(r.body.cameras).toEqual({ total: 2, online: 0, offline: 0, unknown: 2 });
  });

  it('403 for a user without dashboard:view and for TEAM_LEADER', async () => {
    const leader = await overview(teamLeader);
    expect(leader.status).toBe(403);
    const anonymous = await ctx.http.get('/api/dashboard/overview');
    expect(anonymous.status).toBe(401);
  });

  it('does not write an audit row', async () => {
    const [{ n: before }] = await ctx.sql`select count(*)::int as n from "AuditLogs" where "RequestPath" like '/api/dashboard%'`;
    const r = await overview();
    expect(r.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const [{ n: after }] = await ctx.sql`select count(*)::int as n from "AuditLogs" where "RequestPath" like '/api/dashboard%'`;
    expect(after).toBe(before);
  });
});
