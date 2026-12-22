import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNull, lt, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { BookingJobs, Devices, TrackingSessions, WorkOrders } from '../../db/schema';
import { DeviceStatusDisplayService } from '../devices/device-status-display.service';
import { notMissingDevice } from '../devices/device-visibility';
import { CLASSIFICATION, MATCH_STATE } from '../sessions/session-enums';
import { bangkokDayStart, lastBangkokDays, usageByDay } from './usage-by-day';

type PlatformState = 'online' | 'offline' | 'unknown';

export type DashboardOverview = {
  generatedAt: string;
  cameras: { total: number; online: number; offline: number; unknown: number };
  activeSessions: {
    sessionId: string;
    deviceId: string;
    deviceCode: string;
    deviceName: string | null;
    platformState: PlatformState;
    startedAt: string;
    idleOrCharging: boolean;
  }[];
  workOrders: { planned: number; open: number; closedToday: number; cancelledToday: number };
  usage: {
    totalSessions: number;
    days: { date: string; usageSeconds: number; camerasUsed: number; sessions: number }[];
    topCameras: { deviceId: string; deviceCode: string; deviceName: string | null; usageSeconds: number; sessions: number }[];
  };
};

const USAGE_DAYS = 7;
const TOP_CAMERAS = 5;
const RETIRED = 4;
const CACHE_TTL_MS = 5000;

const WORK_ORDER_STATUS = { OPEN: 1, CLOSED: 2, CANCELLED: 3, PLANNED: 6 } as const;

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);
  private inflight: Promise<DashboardOverview> | null = null;
  private cached: { at: number; value: DashboardOverview } | null = null;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly display: DeviceStatusDisplayService,
  ) {}

  clearCache(): void {
    this.cached = null;
    this.inflight = null;
  }

  overview(): Promise<DashboardOverview> {
    if (this.cached && Date.now() - this.cached.at < CACHE_TTL_MS) return Promise.resolve(this.cached.value);
    if (this.inflight) return this.inflight;
    const run: Promise<DashboardOverview> = this.compute()
      .then((value) => {
        if (this.inflight === run) this.cached = { at: Date.now(), value };
        return value;
      })
      .finally(() => {
        if (this.inflight === run) this.inflight = null;
      });
    this.inflight = run;
    return run;
  }

  private async compute(): Promise<DashboardOverview> {
    const [clock] = await this.db.execute<{ now: string | Date }>(sql`select now() as "now"`);
    const now = new Date(clock.now);
    const todayStart = bangkokDayStart(now);
    const todayEnd = new Date(todayStart.getTime() + 24 * 3600 * 1000);
    const firstDayStart = lastBangkokDays(now, USAGE_DAYS)[0].from;

    const [{ devices, states }, sessions, workOrders] = await Promise.all([
      this.devicesWithStates(),
      this.db
        .select({
          id: TrackingSessions.Id,
          deviceId: TrackingSessions.DeviceId,
          startedAt: TrackingSessions.StartedAt,
          endedAt: TrackingSessions.EndedAt,
          matchState: TrackingSessions.MatchState,
          classification: TrackingSessions.Classification,
        })
        .from(TrackingSessions)
        .innerJoin(Devices, eq(Devices.Id, TrackingSessions.DeviceId))
        .where(
          and(
            or(isNull(TrackingSessions.EndedAt), gt(TrackingSessions.EndedAt, firstDayStart)),
            lt(TrackingSessions.StartedAt, now),
            notMissingDevice(),
          ),
        )
        .orderBy(asc(TrackingSessions.StartedAt), asc(TrackingSessions.Id)),
      this.workOrderCounts(todayStart, todayEnd),
    ]);

    const byId = new Map(devices.map((d) => [String(d.id), d]));
    const stateOf = (id: bigint): PlatformState => states.get(String(id)) ?? 'unknown';

    const counted = devices.filter((d) => d.status !== RETIRED);
    const cameras = { total: counted.length, online: 0, offline: 0, unknown: 0 };
    for (const device of counted) cameras[stateOf(device.id)] += 1;

    const isIdle = (s: { matchState: number; classification: number | null }) =>
      s.matchState === MATCH_STATE.CLASSIFIED && s.classification === CLASSIFICATION.IDLE_OR_CHARGING;

    const usage = usageByDay(
      sessions.map((s) => ({ deviceId: s.deviceId, startedAt: s.startedAt, endedAt: s.endedAt, idleOrCharging: isIdle(s) })),
      now,
      USAGE_DAYS,
    );

    const topEntries = usage.perDevice.slice(0, TOP_CAMERAS);
    const missing = topEntries.filter((e) => !byId.has(String(e.deviceId))).map((e) => e.deviceId);
    const extra = new Map<string, { code: string; name: string | null }>();
    if (missing.length > 0) {
      const rows = await this.db
        .select({ id: Devices.Id, code: Devices.DeviceCode, name: Devices.Name })
        .from(Devices)
        .where(inArray(Devices.Id, missing));
      for (const row of rows) extra.set(String(row.id), { code: row.code, name: row.name });
    }

    const activeSessions = sessions
      .filter((s) => s.endedAt === null && byId.has(String(s.deviceId)))
      .map((s) => {
        const device = byId.get(String(s.deviceId))!;
        return {
          sessionId: String(s.id),
          deviceId: String(s.deviceId),
          deviceCode: device.code,
          deviceName: device.name,
          platformState: stateOf(s.deviceId),
          startedAt: s.startedAt.toISOString(),
          idleOrCharging: isIdle(s),
        };
      });

    return {
      generatedAt: now.toISOString(),
      cameras,
      activeSessions,
      workOrders,
      usage: {
        totalSessions: usage.totalSessions,
        days: usage.days,
        topCameras: topEntries.map((entry) => {
          const device = byId.get(String(entry.deviceId)) ?? extra.get(String(entry.deviceId));
          return {
            deviceId: String(entry.deviceId),
            deviceCode: device?.code ?? String(entry.deviceId),
            deviceName: device?.name ?? null,
            usageSeconds: entry.usageSeconds,
            sessions: entry.sessions,
          };
        }),
      },
    };
  }

  private async devicesWithStates() {
    const devices = await this.db
      .select({
        id: Devices.Id,
        vendorDeviceId: Devices.VendorDeviceId,
        code: Devices.DeviceCode,
        name: Devices.Name,
        status: Devices.Status,
      })
      .from(Devices)
      .where(and(eq(Devices.IsDeleted, false), notMissingDevice()));
    const states = await this.statesOf(devices);
    return { devices, states };
  }

  private async statesOf(devices: { id: bigint; vendorDeviceId: string }[]): Promise<Map<string, PlatformState>> {
    try {
      const statuses = await this.display.statuses(devices);
      return new Map([...statuses].map(([id, status]) => [id, status.platformState]));
    } catch (error) {
      this.logger.warn(
        `Could not get camera status for the dashboard, counting cameras as unknown: ${error instanceof Error ? error.message : String(error)}`,
      );
      return new Map();
    }
  }

  private async workOrderCounts(todayStart: Date, todayEnd: Date) {
    const from = todayStart.toISOString();
    const to = todayEnd.toISOString();
    const inToday = (column: SQL | AnyColumn) => sql`${column} >= ${from}::timestamptz and ${column} < ${to}::timestamptz`;
    const [row] = await this.db
      .select({
        planned: sql<number>`count(*) filter (where ${WorkOrders.Status} = ${WORK_ORDER_STATUS.PLANNED} and ${inToday(BookingJobs.PlannedStartAt)})::int`,
        open: sql<number>`count(*) filter (where ${WorkOrders.Status} = ${WORK_ORDER_STATUS.OPEN})::int`,
        closedToday: sql<number>`count(*) filter (where ${WorkOrders.Status} = ${WORK_ORDER_STATUS.CLOSED} and ${inToday(WorkOrders.ClosedAt)})::int`,
        cancelledToday: sql<number>`count(*) filter (where ${WorkOrders.Status} = ${WORK_ORDER_STATUS.CANCELLED} and ${inToday(WorkOrders.ClosedAt)})::int`,
      })
      .from(WorkOrders)
      .innerJoin(BookingJobs, eq(BookingJobs.Id, WorkOrders.BookingJobId));
    return { planned: row.planned, open: row.open, closedToday: row.closedToday, cancelledToday: row.cancelledToday };
  }
}
