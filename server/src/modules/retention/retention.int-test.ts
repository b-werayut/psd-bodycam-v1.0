import { Logger, Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { sql as drizzleSql, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DRIZZLE } from '../../db/db.constants';
import { DbModule } from '../../db/db.module';
import type { DrizzleDB } from '../../db/db.types';
import { monthlyPartitionsAhead, type MonthlyPartition } from '../../db/partitions';
import { createTestUsers, dropTestUsers, type TestSql } from '../../test/int-helpers';
import { RETENTION_BATCH_SIZE } from './retention-rules';
import { RetentionModule } from './retention.module';
import { RetentionService, type RetentionReport, type RetentionTableResult } from './retention.service';

const PREFIX = 'RET-';
const USER_PREFIX = 'ret_';
const SOURCE = 'ret-test';
const AUDIT_ACTION = 'RET_TEST';
const GPS_DEVICE = -9101;

const TABLE_ORDER = [
  'IntegrationCallLogs',
  'IntegrationInbox',
  'Alerts',
  'Notifications',
  'AuthCodeRequests',
  'RefreshTokens',
  'DeviceStatusHistory',
  'TalkSessions',
  'StreamingSessions',
  'EvidenceExports',
  'GpsExports',
  'WorkOrders',
  'TrackingSessions',
  'GpsLocations',
  'AuditLogs',
];

const RETENTION_FK_TARGETS = [
  'WorkOrders',
  'BookingJobs',
  'TrackingSessions',
  'StreamingSessions',
  'TalkSessions',
  'EvidenceExports',
  'Alerts',
  'Notifications',
  'IntegrationInbox',
  'IntegrationCallLogs',
  'DeviceStatusHistory',
  'RefreshTokens',
];

const HANDLED_FOREIGN_KEYS = [
  'Alerts.BookingJobId -> BookingJobs',
  'Alerts.WorkOrderId -> WorkOrders',
  'EvidenceExports.WorkOrderId -> WorkOrders',
  'RefreshTokens.ReplacedByTokenId -> RefreshTokens',
  'TalkSessions.StreamingSessionId -> StreamingSessions',
  'TrackingSessions.PrevSessionId -> TrackingSessions',
  'TrackingSessions.WorkOrderId -> WorkOrders',
  'WorkOrderEvents.BookingJobId -> BookingJobs',
  'WorkOrderEvents.WorkOrderId -> WorkOrders',
  'WorkOrders.BookingJobId -> BookingJobs',
];

const OLD_3M = '100 days';
const NEW_3M = '80 days';
const OLD_12M = '380 days';
const NEW_12M = '350 days';
const OLD_90D = '92 days';
const NEW_90D = '88 days';
const OLD_30D = '32 days';
const NEW_30D = '28 days';

@Module({ imports: [DbModule, RetentionModule] })
class RetentionTestModule {}

let sql: TestSql;
let app: INestApplicationContext;
let service: RetentionService;
let userId: bigint;
let seq = 0;
const createdPartitions: string[] = [];

const key = () => `${PREFIX}${Date.now()}-${++seq}`;
const ago = (interval: string) => sql`now() - ${interval}::interval`;

const dbNow = async (): Promise<Date> => (await sql`select now() as "now"`)[0].now as Date;

const monthAt = (now: Date, offset: number): MonthlyPartition =>
  monthlyPartitionsAhead(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 15)), 0)[0];

const midOf = (now: Date, offset: number) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 15, 12));

const tableOf = (report: RetentionReport, table: string): RetentionTableResult => {
  const found = report.tables.find((t) => t.table === table);
  if (!found) throw new Error(`no result for ${table}`);
  return found;
};

const exists = async (table: string, id: bigint) =>
  (await sql`select 1 from ${sql(table)} where "Id" = ${id}`).length === 1;

const rowOf = async (table: string, id: bigint) => (await sql`select * from ${sql(table)} where "Id" = ${id}`)[0];

const relationExists = async (name: string) =>
  (await sql`select 1 from pg_class where relname = ${name}`).length === 1;

const addDevice = async (): Promise<bigint> => {
  const code = key();
  const [row] = await sql`
    insert into "Devices" ("DeviceCode", "VendorDeviceId", "Kind") values (${code}, ${code}, 1) returning "Id"`;
  return row.Id as bigint;
};

const addSession = async (
  deviceId: bigint,
  started: string,
  ended: string | null,
  opts: { workOrderId?: bigint; prev?: bigint } = {},
): Promise<bigint> => {
  const [row] = await sql`
    insert into "TrackingSessions" ("DeviceId", "StartedAt", "EndedAt", "MatchState", "WorkOrderId", "PrevSessionId")
    values (${deviceId}, ${ago(started)}, ${ended === null ? null : ago(ended)}, ${opts.workOrderId ? 1 : 2},
            ${opts.workOrderId ?? null}, ${opts.prev ?? null})
    returning "Id"`;
  return row.Id as bigint;
};

const addWorkOrder = async (status: number, closed: string | null): Promise<{ id: bigint; jobId: bigint }> => {
  const k = key();
  const [job] = await sql`
    insert into "BookingJobs" ("ExternalJobId", "Status", "Raw", "PayloadHash")
    values (${k}, 1, '{}'::jsonb, ${'0'.repeat(64)})
    returning "Id"`;
  const [wo] = await sql`
    insert into "WorkOrders" ("WorkOrderNo", "Title", "Status", "BookingJobId", "ClosedAt")
    values (${k}, ${k}, ${status}, ${job.Id}, ${closed === null ? null : ago(closed)})
    returning "Id"`;
  return { id: wo.Id as bigint, jobId: job.Id as bigint };
};

const addEvent = async (workOrderId: bigint, opts: { jobId?: bigint; sessionId?: bigint } = {}): Promise<bigint> => {
  const [row] = await sql`
    insert into "WorkOrderEvents" ("WorkOrderId", "EventType", "Source", "BookingJobId", "TrackingSessionId")
    values (${workOrderId}, 1, 1, ${opts.jobId ?? null}, ${opts.sessionId ?? null})
    returning "Id"`;
  return row.Id as bigint;
};

const addAlert = async (
  occurred: string,
  opts: { workOrderId?: bigint; jobId?: bigint; sessionId?: bigint } = {},
): Promise<bigint> => {
  const [row] = await sql`
    insert into "Alerts" ("AlertType", "Severity", "Status", "Title", "OccurredAt", "WorkOrderId", "BookingJobId", "TrackingSessionId")
    values (1, 1, 3, ${key()}, ${ago(occurred)}, ${opts.workOrderId ?? null}, ${opts.jobId ?? null}, ${opts.sessionId ?? null})
    returning "Id"`;
  return row.Id as bigint;
};

const addNotification = async (created: string): Promise<bigint> => {
  const [row] = await sql`
    insert into "Notifications" ("UserId", "NotificationType", "Title", "Body", "Data", "PushStatus", "CreatedAt")
    values (${userId}, 1, ${key()}, 'retention', ${sql.json({ workOrderId: key() })}, 2, ${ago(created)})
    returning "Id"`;
  return row.Id as bigint;
};

const addAuthCode = async (created: string): Promise<bigint> => {
  const [row] = await sql`
    insert into "AuthCodeRequests" ("UserId", "Purpose", "Status", "InstallationId", "DeviceName", "CreatedAt")
    values (${userId}, 2, 3, ${key()}, ${PREFIX + 'device'}, ${ago(created)})
    returning "Id"`;
  return row.Id as bigint;
};

const addRefreshToken = async (expired: string, replacedBy: bigint | null = null): Promise<bigint> => {
  const [row] = await sql`
    insert into "RefreshTokens" ("UserId", "TokenHash", "ExpiresAt", "ReplacedByTokenId") values (${userId}, ${key()}, ${ago(expired)}, ${replacedBy})
    returning "Id"`;
  return row.Id as bigint;
};

const addStream = async (deviceId: bigint, requested: string, ended: boolean): Promise<bigint> => {
  const [row] = await sql`
    insert into "StreamingSessions" ("DeviceId", "UserId", "SessionToken", "Status", "RequestedAt", "EndedAt")
    values (${deviceId}, ${userId}, ${key()}, ${ended ? 4 : 2}, ${ago(requested)}, ${ended ? ago(requested) : null})
    returning "Id"`;
  return row.Id as bigint;
};

const addTalk = async (deviceId: bigint, streamId: bigint, requested: string, ended: boolean): Promise<bigint> => {
  const [row] = await sql`
    insert into "TalkSessions" ("DeviceId", "UserId", "StreamingSessionId", "Status", "RequestedAt", "EndedAt")
    values (${deviceId}, ${userId}, ${streamId}, ${ended ? 3 : 2}, ${ago(requested)}, ${ended ? ago(requested) : null})
    returning "Id"`;
  return row.Id as bigint;
};

const addExport = async (
  deviceId: bigint,
  requested: string,
  status: number,
  workOrderId: bigint | null = null,
): Promise<bigint> => {
  const [row] = await sql`
    insert into "EvidenceExports" ("DeviceId", "WorkOrderId", "StartAt", "EndAt", "Status", "RequestedBy", "RequestedAt")
    values (${deviceId}, ${workOrderId}, ${ago(requested)}, ${ago(requested)}, ${status}, ${userId}, ${ago(requested)})
    returning "Id"`;
  return row.Id as bigint;
};

const addGpsExport = async (deviceId: bigint, requested: string, status: number): Promise<bigint> => {
  const [row] = await sql`
    insert into "GpsExports" ("DeviceIds", "FromDate", "ToDate", "StartAt", "EndAt", "Status", "RequestedBy", "RequestedAt")
    values (${[deviceId.toString()]}::bigint[], ${'2026-01-01'}, ${'2026-01-01'}, ${ago(requested)}, ${ago(requested)}, ${status}, ${userId}, ${ago(requested)})
    returning "Id"`;
  return row.Id as bigint;
};

const addInbox = async (received: string, status: number): Promise<bigint> => {
  const [row] = await sql`
    insert into "IntegrationInbox" ("Source", "ExternalEventId", "Payload", "Status", "ReceivedAt")
    values (${SOURCE}, ${key()}, '{}'::jsonb, ${status}, ${ago(received)})
    returning "Id"`;
  return row.Id as bigint;
};

const addCallLog = async (occurred: string): Promise<bigint> => {
  const [row] = await sql`
    insert into "IntegrationCallLogs" ("Source", "Direction", "Operation", "Outcome", "OccurredAt")
    values (${SOURCE}, 1, 'test', 1, ${ago(occurred)})
    returning "Id"`;
  return row.Id as bigint;
};

const addHistory = async (deviceId: bigint, observed: string): Promise<bigint> => {
  const [row] = await sql`
    insert into "DeviceStatusHistory" ("DeviceId", "ToState", "ObservedAt", "Source")
    values (${deviceId}, 1, ${ago(observed)}, 2)
    returning "Id"`;
  return row.Id as bigint;
};

const addGps = async (recordedAt: Date, tag: number) => {
  await sql`
    insert into "GpsLocations" ("DeviceId", "RecordedAt", "Lat", "Lng") values (${GPS_DEVICE}, ${recordedAt}, ${tag}, 100.5)`;
};

const gpsPartitionOf = async (tag: number): Promise<string | null> => {
  const rows = await sql`
    select tableoid::regclass::text as "part" from "GpsLocations" where "DeviceId" = ${GPS_DEVICE} and "Lat" = ${tag}`;
  return rows.length === 0 ? null : (rows[0].part as string);
};

const addAudit = async (occurredAt: Date): Promise<bigint> => {
  const [row] = await sql`
    insert into "AuditLogs" ("Action", "OccurredAt") values (${AUDIT_ACTION}, ${occurredAt}) returning "Id"`;
  return row.Id as bigint;
};

const auditPartitionOf = async (id: bigint): Promise<string | null> => {
  const rows = await sql`
    select tableoid::regclass::text as "part" from "AuditLogs" where "Action" = ${AUDIT_ACTION} and "Id" = ${id}`;
  return rows.length === 0 ? null : (rows[0].part as string);
};

const createPartitionNamed = async (
  table: 'GpsLocations' | 'AuditLogs',
  name: string,
  from: string,
  to: string,
): Promise<string> => {
  if (await relationExists(name)) return name;
  const column = table === 'GpsLocations' ? 'RecordedAt' : 'OccurredAt';
  await sql.unsafe(`delete from "${table}_default" where "${column}" >= '${from}' and "${column}" < '${to}'`);
  await sql.unsafe(`create table "${name}" partition of "${table}" for values from ('${from}') to ('${to}')`);
  createdPartitions.push(name);
  return name;
};

const createPartition = (table: 'GpsLocations' | 'AuditLogs', month: MonthlyPartition): Promise<string> =>
  createPartitionNamed(table, `${table}_${month.suffix}`, month.from, month.to);

const cleanup = async () => {
  const devices = sql`select "Id" from "Devices" where "DeviceCode" like ${PREFIX + '%'}`;
  const jobs = sql`select "Id" from "BookingJobs" where "ExternalJobId" like ${PREFIX + '%'}`;
  const workOrders = sql`select "Id" from "WorkOrders" where "BookingJobId" in (${jobs})`;
  await sql`delete from "Alerts" where "Title" like ${PREFIX + '%'}`;
  await sql`delete from "Notifications" where "Title" like ${PREFIX + '%'}`;
  await sql`delete from "AuthCodeRequests" where "UserId" = ${userId}`;
  await sql`delete from "RefreshTokens" where "UserId" = ${userId}`;
  await sql`delete from "EvidenceExports" where "DeviceId" in (${devices}) or "RequestedBy" = ${userId}`;
  await sql`delete from "GpsExports" where "RequestedBy" = ${userId}`;
  await sql`delete from "WorkOrderEvents" where "WorkOrderId" in (${workOrders}) or "BookingJobId" in (${jobs})`;
  await sql`delete from "TrackingSessions" where "DeviceId" in (${devices}) or "WorkOrderId" in (${workOrders})`;
  await sql`delete from "WorkOrders" where "BookingJobId" in (${jobs})`;
  await sql`delete from "BookingJobs" where "ExternalJobId" like ${PREFIX + '%'}`;
  await sql`delete from "TalkSessions" where "DeviceId" in (${devices}) or "UserId" = ${userId}`;
  await sql`delete from "StreamingSessions" where "DeviceId" in (${devices}) or "UserId" = ${userId}`;
  await sql`delete from "DeviceStatusHistory" where "DeviceId" in (${devices})`;
  await sql`delete from "GpsLocations" where "DeviceId" = ${GPS_DEVICE}`;
  await sql`delete from "AuditLogs" where "Action" = ${AUDIT_ACTION}`;
  await sql`delete from "IntegrationCallLogs" where "Source" = ${SOURCE}`;
  await sql`delete from "IntegrationInbox" where "Source" = ${SOURCE}`;
  await sql`delete from "Devices" where "DeviceCode" like ${PREFIX + '%'}`;
};

const dropCreatedPartitions = async () => {
  while (createdPartitions.length > 0) {
    const name = createdPartitions.pop() as string;
    await sql.unsafe(`drop table if exists "${name}"`);
  }
};

type Seeded = Record<string, { old: bigint; kept: bigint }>;

const seedOldAndNew = async (): Promise<{ ids: Seeded; gps: { old: number; kept: number }; now: Date }> => {
  const now = await dbNow();
  const device = await addDevice();
  const streamOld = await addStream(device, OLD_12M, true);
  const streamNew = await addStream(device, NEW_12M, true);
  const woOld = await addWorkOrder(2, OLD_3M);
  const woNew = await addWorkOrder(2, NEW_3M);
  const ids: Seeded = {
    IntegrationCallLogs: { old: await addCallLog(OLD_30D), kept: await addCallLog(NEW_30D) },
    IntegrationInbox: { old: await addInbox(OLD_30D, 2), kept: await addInbox(NEW_30D, 2) },
    Alerts: { old: await addAlert(OLD_90D), kept: await addAlert(NEW_90D) },
    Notifications: { old: await addNotification(OLD_90D), kept: await addNotification(NEW_90D) },
    AuthCodeRequests: { old: await addAuthCode(OLD_30D), kept: await addAuthCode(NEW_30D) },
    RefreshTokens: { old: await addRefreshToken(OLD_30D), kept: await addRefreshToken(NEW_30D) },
    DeviceStatusHistory: { old: await addHistory(device, OLD_3M), kept: await addHistory(device, NEW_3M) },
    TalkSessions: {
      old: await addTalk(device, streamOld, OLD_12M, true),
      kept: await addTalk(device, streamNew, NEW_12M, true),
    },
    StreamingSessions: { old: streamOld, kept: streamNew },
    EvidenceExports: { old: await addExport(device, OLD_12M, 4), kept: await addExport(device, NEW_12M, 4) },
    GpsExports: { old: await addGpsExport(device, OLD_12M, 4), kept: await addGpsExport(device, NEW_12M, 4) },
    WorkOrders: { old: woOld.id, kept: woNew.id },
    BookingJobs: { old: woOld.jobId, kept: woNew.jobId },
    TrackingSessions: {
      old: await addSession(device, '101 days', OLD_3M),
      kept: await addSession(device, '81 days', NEW_3M),
    },
    AuditLogs: { old: await addAudit(midOf(now, -14)), kept: await addAudit(now) },
  };
  await addGps(midOf(now, -6), 1.5);
  await addGps(now, 2.5);
  return { ids, gps: { old: 1.5, kept: 2.5 }, now };
};

type TableRunner = { runTable: (table: string, ...rest: unknown[]) => Promise<void> };
type TxExecute = (query: unknown) => Promise<unknown>;

const trackCurrentTable = (): (() => string) => {
  const runner = service as unknown as TableRunner;
  const originalRunTable = runner.runTable.bind(service);
  let current = '';
  vi.spyOn(runner, 'runTable').mockImplementation((table: string, ...rest: unknown[]) => {
    current = table;
    return originalRunTable(table, ...rest);
  });
  return () => current;
};

const spyBatches = (
  currentTable: () => string,
  afterStatement: (table: string, statementIndex: number) => Promise<void> = async () => undefined,
): Map<string, number> => {
  const db = app.get<DrizzleDB>(DRIZZLE);
  const originalTransaction = db.transaction.bind(db);
  const perTable = new Map<string, number>();
  vi.spyOn(db, 'transaction').mockImplementation(((...args: Parameters<DrizzleDB['transaction']>) => {
    const table = currentTable();
    perTable.set(table, (perTable.get(table) ?? 0) + 1);
    const [run, config] = args;
    return originalTransaction(async (tx) => {
      const target = tx as unknown as { execute: TxExecute };
      const originalExecute = target.execute.bind(tx);
      let statementIndex = 0;
      target.execute = async (query: unknown) => {
        const rows = await originalExecute(query);
        await afterStatement(table, statementIndex++);
        return rows;
      };
      return run(tx);
    }, config);
  }) as DrizzleDB['transaction']);
  return perTable;
};

beforeAll(async () => {
  sql = postgres(process.env.DATABASE_URL as string, {
    max: 4,
    types: { bigint: postgres.BigInt },
    onnotice: () => undefined,
  }) as unknown as TestSql;
  const users = await createTestUsers(sql, [{ username: `${USER_PREFIX}operator`, role: 'OPERATOR' }], 'x');
  userId = users.get(`${USER_PREFIX}operator`) as bigint;
  app = await NestFactory.createApplicationContext(RetentionTestModule, { logger: false });
  service = app.get(RetentionService);
});

beforeEach(async () => {
  await cleanup();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await dropCreatedPartitions();
});

afterAll(async () => {
  await cleanup();
  await dropCreatedPartitions();
  await dropTestUsers(sql, [`${USER_PREFIX}%`]);
  await app?.close();
  await sql.end();
});

describe('RetentionService', () => {
  it('deletes only rows past their cutoff in each table and keeps the rest', async () => {
    const { ids, gps, now } = await seedOldAndNew();
    const oldIgnoredInbox = await addInbox(OLD_30D, 4);

    const report = await service.apply();

    expect(await exists('IntegrationInbox', oldIgnoredInbox)).toBe(false);

    expect(report.tables.map((t) => t.table)).toEqual(TABLE_ORDER);
    expect(report.tables.filter((t) => t.error)).toEqual([]);
    expect(new Date(report.now).getTime()).toBeGreaterThanOrEqual(now.getTime() - 1000);
    expect(Object.keys(report.cutoffs)).toEqual(
      expect.arrayContaining(['gpsPartitionBefore', 'auditPartitionBefore', 'workOrders', 'alerts', 'inbox']),
    );
    for (const [table, { old, kept }] of Object.entries(ids)) {
      expect({ table, old: await exists(table, old) }).toEqual({ table, old: false });
      expect({ table, kept: await exists(table, kept) }).toEqual({ table, kept: true });
    }
    for (const table of TABLE_ORDER.filter((t) => t !== 'GpsLocations')) {
      expect({ table, rows: tableOf(report, table).rows > 0 }).toEqual({ table, rows: true });
    }
    expect(await gpsPartitionOf(gps.old)).toBeNull();
    expect(await gpsPartitionOf(gps.kept)).not.toBeNull();
  });

  it('deletes Failed and Expired GpsExports older than 12 months, keeps Ready and recent rows', async () => {
    const device = await addDevice();
    const oldFailed = await addGpsExport(device, OLD_12M, 4);
    const oldExpired = await addGpsExport(device, OLD_12M, 5);
    const oldReady = await addGpsExport(device, OLD_12M, 3);
    const oldQueued = await addGpsExport(device, OLD_12M, 1);
    const recentFailed = await addGpsExport(device, NEW_12M, 4);

    const plan = await service.plan();
    const applied = await service.apply();

    expect(tableOf(applied, 'GpsExports').rows).toBe(tableOf(plan, 'GpsExports').rows);
    expect(await exists('GpsExports', oldFailed)).toBe(false);
    expect(await exists('GpsExports', oldExpired)).toBe(false);
    expect(await exists('GpsExports', oldReady)).toBe(true);
    expect(await exists('GpsExports', oldQueued)).toBe(true);
    expect(await exists('GpsExports', recentFailed)).toBe(true);
  });

  it('deletes refresh tokens 30 days after they expired, also when a kept one still points at them', async () => {
    const newest = await addRefreshToken(OLD_30D);
    const middle = await addRefreshToken(OLD_30D, newest);
    const oldest = await addRefreshToken(OLD_30D, middle);
    const keptButPointing = await addRefreshToken(NEW_30D, newest);
    const live = await addRefreshToken('-1 hour');
    const liveBefore = await addRefreshToken(NEW_30D, live);

    const plan = await service.plan();
    const applied = await service.apply();

    expect(tableOf(applied, 'RefreshTokens').error).toBeUndefined();
    expect(tableOf(applied, 'RefreshTokens').rows).toBe(tableOf(plan, 'RefreshTokens').rows);
    for (const id of [newest, middle, oldest]) expect(await exists('RefreshTokens', id)).toBe(false);
    expect(await rowOf('RefreshTokens', keptButPointing)).toMatchObject({ ReplacedByTokenId: null });
    expect(await rowOf('RefreshTokens', liveBefore)).toMatchObject({ ReplacedByTokenId: live });
    expect(await exists('RefreshTokens', live)).toBe(true);
  });

  it('deletes notifications older than 90 days and keeps newer', async () => {
    const old = await addNotification(OLD_90D);
    const unreadOld = await addNotification(OLD_90D);
    const kept = await addNotification(NEW_90D);
    await sql`update "Notifications" set "ReadAt" = now() where "Id" = ${old}`;

    const plan = await service.plan();
    const applied = await service.apply();

    expect(tableOf(applied, 'Notifications').rows).toBe(tableOf(plan, 'Notifications').rows);
    expect(tableOf(applied, 'Notifications').rows).toBeGreaterThanOrEqual(2);
    expect(await exists('Notifications', old)).toBe(false);
    expect(await exists('Notifications', unreadOld)).toBe(false);
    expect(await exists('Notifications', kept)).toBe(true);
  });

  it('keeps open sessions, Open and Planned work orders, Dead / Pending / Failed inbox rows, Ready exports and unfinished streams even when old', async () => {
    const device = await addDevice();
    const otherDevice = await addDevice();
    const openSession = await addSession(device, OLD_3M, null);
    const closedWithOpenSession = await addWorkOrder(2, OLD_3M);
    const attachedOpenSession = await addSession(otherDevice, OLD_3M, null, {
      workOrderId: closedWithOpenSession.id,
    });
    const openWo = await addWorkOrder(1, null);
    const plannedWo = await addWorkOrder(6, null);
    const dead = await addInbox(OLD_30D, 5);
    const pending = await addInbox(OLD_30D, 1);
    const failedInbox = await addInbox(OLD_30D, 3);
    const ready = await addExport(device, OLD_12M, 3);
    const queued = await addExport(device, OLD_12M, 1);
    const processing = await addExport(device, OLD_12M, 2);
    const unfinishedStream = await addStream(device, OLD_12M, false);
    const streamWithOpenTalk = await addStream(device, OLD_12M, true);
    const openTalk = await addTalk(device, streamWithOpenTalk, OLD_12M, false);
    const streamWithNewTalk = await addStream(otherDevice, OLD_12M, true);
    const newTalk = await addTalk(otherDevice, streamWithNewTalk, NEW_12M, true);

    const report = await service.apply();

    expect(report.tables.filter((t) => t.error)).toEqual([]);
    const kept: [string, bigint][] = [
      ['TrackingSessions', openSession],
      ['TrackingSessions', attachedOpenSession],
      ['WorkOrders', closedWithOpenSession.id],
      ['BookingJobs', closedWithOpenSession.jobId],
      ['WorkOrders', openWo.id],
      ['BookingJobs', openWo.jobId],
      ['WorkOrders', plannedWo.id],
      ['BookingJobs', plannedWo.jobId],
      ['IntegrationInbox', dead],
      ['IntegrationInbox', pending],
      ['IntegrationInbox', failedInbox],
      ['EvidenceExports', ready],
      ['EvidenceExports', queued],
      ['EvidenceExports', processing],
      ['StreamingSessions', unfinishedStream],
      ['StreamingSessions', streamWithOpenTalk],
      ['TalkSessions', openTalk],
      ['StreamingSessions', streamWithNewTalk],
      ['TalkSessions', newTalk],
    ];
    for (const [table, id] of kept) {
      expect({ table, id, kept: await exists(table, id) }).toEqual({ table, id, kept: true });
    }
  });

  it('old work order: deletes its events, sessions and booking job; sets Alerts.WorkOrderId / BookingJobId and EvidenceExports.WorkOrderId to null on kept rows', async () => {
    const device = await addDevice();
    const old = await addWorkOrder(2, OLD_3M);
    const s1 = await addSession(device, '102 days', '101 days', { workOrderId: old.id });
    const s2 = await addSession(device, '101 days', OLD_3M, { workOrderId: old.id });
    const successor = await addSession(device, '11 days', '10 days', { prev: s2 });
    const e1 = await addEvent(old.id, { jobId: old.jobId, sessionId: s1 });
    const e2 = await addEvent(old.id);
    const other = await addWorkOrder(1, null);
    const otherEvent = await addEvent(other.id, { jobId: old.jobId, sessionId: s1 });
    const alert = await addAlert('1 day', { workOrderId: old.id, jobId: old.jobId, sessionId: s1 });
    const ready = await addExport(device, '1 day', 3, old.id);
    const failed = await addExport(device, '1 day', 4, old.id);

    const report = await service.apply();

    expect(tableOf(report, 'WorkOrders').error).toBeUndefined();
    expect(tableOf(report, 'WorkOrders').rows).toBeGreaterThanOrEqual(1);
    expect(await exists('WorkOrders', old.id)).toBe(false);
    expect(await exists('BookingJobs', old.jobId)).toBe(false);
    expect(await exists('WorkOrderEvents', e1)).toBe(false);
    expect(await exists('WorkOrderEvents', e2)).toBe(false);
    expect(await exists('TrackingSessions', s1)).toBe(false);
    expect(await exists('TrackingSessions', s2)).toBe(false);

    expect(await rowOf('TrackingSessions', successor)).toMatchObject({ PrevSessionId: null });
    expect(await rowOf('WorkOrders', other.id)).toMatchObject({ Id: other.id });
    expect(await rowOf('BookingJobs', other.jobId)).toMatchObject({ Id: other.jobId });
    expect(await rowOf('WorkOrderEvents', otherEvent)).toMatchObject({
      WorkOrderId: other.id,
      BookingJobId: null,
      TrackingSessionId: null,
    });
    expect(await rowOf('Alerts', alert)).toMatchObject({
      WorkOrderId: null,
      BookingJobId: null,
      TrackingSessionId: null,
    });
    expect(await rowOf('EvidenceExports', ready)).toMatchObject({ WorkOrderId: null, Status: 3 });
    expect(await rowOf('EvidenceExports', failed)).toMatchObject({ WorkOrderId: null, Status: 4 });
  });

  it('Review Focus 1: old session whose successor is kept: successor PrevSessionId becomes null, no FK error', async () => {
    const device = await addDevice();
    const a0 = await addSession(device, '120 days', '119 days');
    const a = await addSession(device, '119 days', '118 days', { prev: a0 });
    const b = await addSession(device, '60 days', '59 days', { prev: a });
    const c = await addSession(device, '1 day', null, { prev: b });
    const alert = await addAlert('1 day', { sessionId: a });

    const report = await service.apply();

    expect(tableOf(report, 'TrackingSessions').error).toBeUndefined();
    expect(tableOf(report, 'TrackingSessions').rows).toBeGreaterThanOrEqual(2);
    expect(await exists('TrackingSessions', a0)).toBe(false);
    expect(await exists('TrackingSessions', a)).toBe(false);
    expect(await rowOf('TrackingSessions', b)).toMatchObject({ PrevSessionId: null });
    expect(await rowOf('TrackingSessions', c)).toMatchObject({ PrevSessionId: b });
    expect(await rowOf('Alerts', alert)).toMatchObject({ TrackingSessionId: null });
  });

  it('drops GpsLocations / AuditLogs partitions older than the cutoff, keeps newer ones and _default, deletes old rows inside _default', async () => {
    const now = await dbNow();
    const gpsOldest = await createPartition('GpsLocations', monthAt(now, -5));
    const gpsOld = await createPartition('GpsLocations', monthAt(now, -4));
    const gpsKept = await createPartition('GpsLocations', monthAt(now, -3));
    const auditOld = await createPartition('AuditLogs', monthAt(now, -13));
    const auditKept = await createPartition('AuditLogs', monthAt(now, -12));

    await addGps(midOf(now, -4), 1.1);
    await addGps(midOf(now, -6), 2.2);
    await addGps(midOf(now, -3), 3.3);
    await addGps(midOf(now, -2), 4.4);
    expect(await gpsPartitionOf(1.1)).toBe(`"${gpsOld}"`);
    expect(await gpsPartitionOf(2.2)).toBe('"GpsLocations_default"');
    expect(await gpsPartitionOf(3.3)).toBe(`"${gpsKept}"`);

    const auditInOld = await addAudit(midOf(now, -13));
    const auditInDefault = await addAudit(midOf(now, -14));
    const auditInKept = await addAudit(midOf(now, -12));
    const auditNewer = await addAudit(midOf(now, -11));
    expect(await auditPartitionOf(auditInDefault)).toBe('"AuditLogs_default"');

    const report = await service.apply();

    const gps = tableOf(report, 'GpsLocations');
    const audit = tableOf(report, 'AuditLogs');
    expect(gps.error).toBeUndefined();
    expect(audit.error).toBeUndefined();
    expect(gps.partitions.filter((p) => [gpsOldest, gpsOld, gpsKept].includes(p))).toEqual([gpsOldest, gpsOld]);
    expect(audit.partitions.filter((p) => [auditOld, auditKept].includes(p))).toEqual([auditOld]);
    expect(gps.rows).toBeGreaterThanOrEqual(1);
    expect(audit.rows).toBeGreaterThanOrEqual(1);

    expect(await relationExists(gpsOldest)).toBe(false);
    expect(await relationExists(gpsOld)).toBe(false);
    expect(await relationExists(auditOld)).toBe(false);
    expect(await relationExists(gpsKept)).toBe(true);
    expect(await relationExists(auditKept)).toBe(true);
    expect(await relationExists('GpsLocations_default')).toBe(true);
    expect(await relationExists('AuditLogs_default')).toBe(true);

    expect(await gpsPartitionOf(1.1)).toBeNull();
    expect(await gpsPartitionOf(2.2)).toBeNull();
    expect(await gpsPartitionOf(3.3)).toBe(`"${gpsKept}"`);
    expect(await gpsPartitionOf(4.4)).not.toBeNull();
    expect(await auditPartitionOf(auditInOld)).toBeNull();
    expect(await auditPartitionOf(auditInDefault)).toBeNull();
    expect(await auditPartitionOf(auditInKept)).toBe(`"${auditKept}"`);
    expect(await auditPartitionOf(auditNewer)).not.toBeNull();
  });

  it('batches: 12,000 old DeviceStatusHistory rows are all deleted in one apply (3 batches)', async () => {
    await service.apply();
    const device = await addDevice();
    await sql`
      insert into "DeviceStatusHistory" ("DeviceId", "ToState", "ObservedAt", "Source")
      select ${device}, 1, now() - ${OLD_3M}::interval - make_interval(secs => g), 2
      from generate_series(1, 12000) as g`;
    const planned = tableOf(await service.plan(), 'DeviceStatusHistory').rows;
    expect(planned).toBe(12_000);

    const transactionsByTable = spyBatches(trackCurrentTable());

    const report = await service.apply();

    expect(tableOf(report, 'DeviceStatusHistory')).toEqual({ table: 'DeviceStatusHistory', rows: 12_000, partitions: [] });
    expect(transactionsByTable.get('DeviceStatusHistory')).toBe(Math.ceil(12_000 / RETENTION_BATCH_SIZE));
    expect((await sql`select count(*)::int as "n" from "DeviceStatusHistory" where "DeviceId" = ${device}`)[0].n).toBe(0);
  });

  it('a work order reopened between the pick and the lock is skipped and the rest of the batch is still deleted', async () => {
    await service.apply();
    const device = await addDevice();
    const first = await addWorkOrder(2, OLD_3M);
    const reopened = await addWorkOrder(2, OLD_3M);
    const last = await addWorkOrder(3, OLD_3M);
    const reopenedSession = await addSession(device, '102 days', '101 days', { workOrderId: reopened.id });
    const reopenedEvent = await addEvent(reopened.id, { jobId: reopened.jobId });
    const firstEvent = await addEvent(first.id, { jobId: first.jobId });
    const lastSession = await addSession(device, '101 days', OLD_3M, { workOrderId: last.id });
    await addSession(device, '2 days', '1 day');
    let reopenedAfterPick = false;
    spyBatches(trackCurrentTable(), async (table, statementIndex) => {
      if (table !== 'WorkOrders' || statementIndex !== 0 || reopenedAfterPick) return;
      reopenedAfterPick = true;
      await sql`update "WorkOrders" set "Status" = 1, "ClosedAt" = null where "Id" = ${reopened.id}`;
    });

    const report = await service.apply();

    expect(reopenedAfterPick).toBe(true);
    expect(tableOf(report, 'WorkOrders')).toEqual({
      table: 'WorkOrders',
      rows: 2,
      partitions: [],
      cascaded: { BookingJobs: 2, WorkOrderEvents: 1, TrackingSessions: 1 },
    });
    expect(await exists('WorkOrders', first.id)).toBe(false);
    expect(await exists('BookingJobs', first.jobId)).toBe(false);
    expect(await exists('WorkOrderEvents', firstEvent)).toBe(false);
    expect(await exists('WorkOrders', last.id)).toBe(false);
    expect(await exists('BookingJobs', last.jobId)).toBe(false);
    expect(await exists('TrackingSessions', lastSession)).toBe(false);
    expect(await rowOf('WorkOrders', reopened.id)).toMatchObject({ Status: 1, ClosedAt: null });
    expect(await exists('BookingJobs', reopened.jobId)).toBe(true);
    expect(await exists('WorkOrderEvents', reopenedEvent)).toBe(true);
    expect(await rowOf('TrackingSessions', reopenedSession)).toMatchObject({ WorkOrderId: reopened.id });
  });

  it('a batch whose every picked work order was reopened before the lock deletes nothing and keeps its job and events', async () => {
    await service.apply();
    const reopened = await addWorkOrder(2, OLD_3M);
    const event = await addEvent(reopened.id, { jobId: reopened.jobId });
    let reopenedAfterPick = false;
    spyBatches(trackCurrentTable(), async (table, statementIndex) => {
      if (table !== 'WorkOrders' || statementIndex !== 0 || reopenedAfterPick) return;
      reopenedAfterPick = true;
      await sql`update "WorkOrders" set "Status" = 1, "ClosedAt" = null where "Id" = ${reopened.id}`;
    });

    const report = await service.apply();

    expect(reopenedAfterPick).toBe(true);
    expect(tableOf(report, 'WorkOrders')).toEqual({
      table: 'WorkOrders',
      rows: 0,
      partitions: [],
      cascaded: { BookingJobs: 0, WorkOrderEvents: 0, TrackingSessions: 0 },
    });
    expect(await rowOf('WorkOrders', reopened.id)).toMatchObject({ Status: 1, ClosedAt: null });
    expect(await exists('BookingJobs', reopened.jobId)).toBe(true);
    expect(await exists('WorkOrderEvents', event)).toBe(true);
  });

  it('a failure that is not an Error is reported by its text and the other tables still run', async () => {
    const oldCallLog = await addCallLog(OLD_30D);
    const runner = service as unknown as TableRunner;
    const originalRunTable = runner.runTable.bind(service);
    vi.spyOn(runner, 'runTable').mockImplementation((table: string, ...rest: unknown[]) =>
      table === 'Alerts' ? Promise.reject('Alerts storage offline') : originalRunTable(table, ...rest),
    );
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    const report = await service.apply();

    expect(tableOf(report, 'Alerts')).toEqual({ table: 'Alerts', rows: 0, partitions: [], error: 'Alerts storage offline' });
    expect(report.tables.filter((t) => t.error).map((t) => t.table)).toEqual(['Alerts']);
    expect(await exists('IntegrationCallLogs', oldCallLog)).toBe(false);
  });

  it.each(['TrackingSessions', 'WorkOrders'] as const)('rolls back %s reference changes if the guarded delete affects no rows', async (table) => {
    await service.apply();
    const device = await addDevice();
    const session = table === 'TrackingSessions' ? await addSession(device, '101 days', OLD_3M) : null;
    const successor = await addSession(device, '2 days', '1 day', session === null ? {} : { prev: session });
    const order = table === 'WorkOrders' ? await addWorkOrder(2, OLD_3M) : null;
    const event = order ? await addEvent(order.id, { jobId: order.jobId }) : null;
    const db = app.get<DrizzleDB>(DRIZZLE);
    const transaction = db.transaction.bind(db);
    const dialect = new PgDialect();
    let intercepted = false;
    const spy = vi.spyOn(db, 'transaction').mockImplementation((run, config) => transaction(async (tx) => {
      const target = tx as unknown as { execute: TxExecute };
      const execute = target.execute.bind(tx);
      target.execute = (query) => {
        const statement = dialect.sqlToQuery(query as SQL).sql;
        if (statement.includes(`delete from "${table}" where "Id" = any`)) {
          intercepted = true;
          return execute(drizzleSql`select 0::int as n`);
        }
        return execute(query);
      };
      return run(tx);
    }, config));
    try {
      const report = await service.apply();
      expect(intercepted).toBe(true);
      expect(tableOf(report, table)).toMatchObject({
        rows: 0,
        error: `${table} changed during a batch (0 of 1 still due), batch rolled back`,
      });
      if (session !== null) {
        expect(await rowOf('TrackingSessions', successor)).toMatchObject({ PrevSessionId: session });
        expect(await exists('TrackingSessions', session)).toBe(true);
      }
      if (order !== null && event !== null) {
        expect(await exists('WorkOrders', order.id)).toBe(true);
        expect(await exists('BookingJobs', order.jobId)).toBe(true);
        expect(await exists('WorkOrderEvents', event)).toBe(true);
      }
    } finally {
      spy.mockRestore();
    }
  });

  it('an old partition that cannot be locked within the timeout is reported by name and dropped on the next run', async () => {
    const now = await dbNow();
    const gpsOld = await createPartition('GpsLocations', monthAt(now, -5));
    const oldCallLog = await addCallLog(OLD_30D);

    const blocked = await sql.begin(async (holder) => {
      await holder`lock table "GpsLocations" in access share mode`;
      return service.apply();
    });

    const gps = tableOf(blocked, 'GpsLocations');
    expect(gps.error).toContain(`Could not drop partition ${gpsOld}`);
    expect(gps.error).toContain('lock timeout');
    expect(gps.partitions).not.toContain(gpsOld);
    expect(await relationExists(gpsOld)).toBe(true);
    expect(blocked.tables.filter((t) => t.error).map((t) => t.table)).toEqual(['GpsLocations']);
    expect(await exists('IntegrationCallLogs', oldCallLog)).toBe(false);

    const rerun = await service.apply();
    expect(tableOf(rerun, 'GpsLocations').error).toBeUndefined();
    expect(tableOf(rerun, 'GpsLocations').partitions).toContain(gpsOld);
    expect(await relationExists(gpsOld)).toBe(false);
  });

  it('plan() reports the same counts apply() then deletes, and a second apply() deletes nothing', async () => {
    await service.apply();
    await seedOldAndNew();
    const device = await addDevice();
    const streamWithOpenTalk = await addStream(device, OLD_12M, true);
    await addTalk(device, streamWithOpenTalk, OLD_12M, false);
    const streamWithNewTalk = await addStream(device, OLD_12M, true);
    await addTalk(device, streamWithNewTalk, NEW_12M, true);
    const now = await dbNow();
    const gpsOld = await createPartition('GpsLocations', monthAt(now, -5));
    await addGps(midOf(now, -5), 5.5);

    const plan = await service.plan();
    expect(await gpsPartitionOf(5.5)).toBe(`"${gpsOld}"`);
    expect(tableOf(plan, 'GpsLocations').partitions).toContain(gpsOld);
    expect(tableOf(plan, 'StreamingSessions').rows).toBeGreaterThanOrEqual(1);

    const applied = await service.apply();
    const shape = (report: RetentionReport) =>
      report.tables.map(({ table, rows, partitions, partitionRows, cascaded, error }) => ({
        table,
        rows,
        partitions,
        partitionRows,
        cascaded,
        error,
      }));
    expect(shape(applied)).toEqual(shape(plan));
    expect(tableOf(plan, 'WorkOrders').cascaded).toEqual({ BookingJobs: 1, WorkOrderEvents: 0, TrackingSessions: 0 });
    expect(tableOf(plan, 'GpsLocations').partitionRows).toEqual(expect.any(Number));
    expect(tableOf(plan, 'AuditLogs').partitionRows).toEqual(expect.any(Number));
    expect(applied.tables.filter((t) => t.error)).toEqual([]);

    const again = await service.apply();
    expect(again.tables.map(({ table, rows, partitions }) => ({ table, rows, partitions }))).toEqual(
      TABLE_ORDER.map((table) => ({ table, rows: 0, partitions: [] })),
    );
    expect(tableOf(again, 'WorkOrders').cascaded).toEqual({ BookingJobs: 0, WorkOrderEvents: 0, TrackingSessions: 0 });
    expect(again.tables.filter((t) => t.error)).toEqual([]);
  });

  it('Review Focus 4: an error on one table (forced via a spy) is reported and the other tables still run', async () => {
    const device = await addDevice();
    const oldCallLog = await addCallLog(OLD_30D);
    const oldAlert = await addAlert(OLD_90D);
    const oldHistory = await addHistory(device, OLD_3M);
    const oldSession = await addSession(device, '101 days', OLD_3M);
    await addSession(device, '2 days', '1 day');

    const runner = service as unknown as { runTable: (table: string, ...rest: unknown[]) => Promise<void> };
    const originalRunTable = runner.runTable.bind(service);
    const spy = vi.spyOn(runner, 'runTable').mockImplementation(async (table: string, ...rest: unknown[]) => {
      if (table === 'Alerts') throw new Error('forced failure');
      return originalRunTable(table, ...rest);
    });
    const logged = vi.spyOn(Logger.prototype, 'error');

    const report = await service.apply();

    expect(report.tables.map((t) => t.table)).toEqual(TABLE_ORDER);
    expect(tableOf(report, 'Alerts')).toEqual({ table: 'Alerts', rows: 0, partitions: [], error: 'forced failure' });
    expect(report.tables.filter((t) => t.error).map((t) => t.table)).toEqual(['Alerts']);
    expect(logged).toHaveBeenCalledWith(expect.stringMatching(/Alerts.*forced failure/));
    expect(await exists('Alerts', oldAlert)).toBe(true);
    expect(await exists('IntegrationCallLogs', oldCallLog)).toBe(false);
    expect(await exists('DeviceStatusHistory', oldHistory)).toBe(false);
    expect(await exists('TrackingSessions', oldSession)).toBe(false);

    spy.mockRestore();
    const rerun = await service.apply();
    expect(rerun.tables.filter((t) => t.error)).toEqual([]);
    expect(tableOf(rerun, 'Alerts').rows).toBeGreaterThanOrEqual(1);
    expect(await exists('Alerts', oldAlert)).toBe(false);
  });

  it('plan reports the booking jobs, events and attached sessions deleted with old work orders and the estimated rows of partitions to drop, and apply reports the same', async () => {
    await service.apply();
    const now = await dbNow();
    const device = await addDevice();
    const withSessions = await addWorkOrder(2, OLD_3M);
    const s1 = await addSession(device, '103 days', '102 days', { workOrderId: withSessions.id });
    const s2 = await addSession(device, '102 days', '101 days', { workOrderId: withSessions.id });
    await addEvent(withSessions.id, { jobId: withSessions.jobId, sessionId: s1 });
    await addEvent(withSessions.id, { sessionId: s2 });
    const eventsOnly = await addWorkOrder(3, OLD_3M);
    await addEvent(eventsOnly.id);
    await addSession(device, '2 days', '1 day');
    const gpsOld = await createPartition('GpsLocations', monthAt(now, -5));
    const gpsAt = midOf(now, -5).getTime();
    await addGps(new Date(gpsAt), 6.1);
    await addGps(new Date(gpsAt + 60_000), 6.2);
    await addGps(new Date(gpsAt + 120_000), 6.3);
    await sql.unsafe(`analyze "${gpsOld}"`);
    const cascaded = { BookingJobs: 2, WorkOrderEvents: 3, TrackingSessions: 2 };

    const plan = await service.plan();
    const applied = await service.apply();

    for (const report of [plan, applied]) {
      expect(tableOf(report, 'WorkOrders')).toMatchObject({ rows: 2, cascaded });
      expect(tableOf(report, 'GpsLocations')).toMatchObject({ partitions: [gpsOld], partitionRows: 3 });
    }
    expect(await exists('TrackingSessions', s1)).toBe(false);
    expect(await exists('TrackingSessions', s2)).toBe(false);
  });

  it('a partition named like an old month whose real range reaches past the cutoff is not dropped and is logged as a warning', async () => {
    await service.apply();
    const now = await dbNow();
    const misnamed = await createPartitionNamed(
      'GpsLocations',
      'GpsLocations_202001',
      monthAt(now, -4).from,
      monthAt(now, -2).from,
    );
    await addGps(midOf(now, -4), 7.1);
    const warned = vi.spyOn(Logger.prototype, 'warn');

    const plan = await service.plan();
    const applied = await service.apply();

    for (const report of [plan, applied]) {
      expect(tableOf(report, 'GpsLocations').partitions).not.toContain(misnamed);
      expect(tableOf(report, 'GpsLocations').error).toBeUndefined();
    }
    expect(await relationExists(misnamed)).toBe(true);
    expect(await gpsPartitionOf(7.1)).toBe(`"${misnamed}"`);
    expect(warned).toHaveBeenCalledWith(expect.stringMatching(/GpsLocations_202001/));
  });

  it('never deletes the newest closed session of a device: an only old session is kept, an older one before a newer closed session is deleted', async () => {
    await service.apply();
    const lonely = await addDevice();
    const onlyOld = await addSession(lonely, '120 days', '110 days');
    const busy = await addDevice();
    const older = await addSession(busy, '120 days', '110 days');
    const newestClosed = await addSession(busy, '105 days', '100 days', { prev: older });
    const reopened = await addDevice();
    const lastClosed = await addSession(reopened, '120 days', '110 days');
    await addSession(reopened, '1 day', null, { prev: lastClosed });

    const plan = await service.plan();
    const applied = await service.apply();

    expect(tableOf(plan, 'TrackingSessions').rows).toBe(1);
    expect(tableOf(applied, 'TrackingSessions').rows).toBe(1);
    expect(await exists('TrackingSessions', older)).toBe(false);
    expect(await rowOf('TrackingSessions', newestClosed)).toMatchObject({ PrevSessionId: null });
    expect(await exists('TrackingSessions', onlyOld)).toBe(true);
    expect(await exists('TrackingSessions', lastClosed)).toBe(true);
  });

  it('an old work order whose attached session is still the newest closed session of its device is kept until the device closes a newer one', async () => {
    await service.apply();
    const device = await addDevice();
    const held = await addWorkOrder(2, OLD_3M);
    const session = await addSession(device, '102 days', '101 days', { workOrderId: held.id });
    const event = await addEvent(held.id, { jobId: held.jobId });

    const plan = await service.plan();
    const applied = await service.apply();

    expect(tableOf(plan, 'WorkOrders').rows).toBe(0);
    expect(tableOf(applied, 'WorkOrders').rows).toBe(0);
    expect(await exists('WorkOrders', held.id)).toBe(true);
    expect(await exists('BookingJobs', held.jobId)).toBe(true);
    expect(await exists('WorkOrderEvents', event)).toBe(true);
    expect(await exists('TrackingSessions', session)).toBe(true);

    await addSession(device, '2 days', '1 day');
    const next = await service.apply();

    expect(tableOf(next, 'WorkOrders')).toMatchObject({
      rows: 1,
      cascaded: { BookingJobs: 1, WorkOrderEvents: 1, TrackingSessions: 1 },
    });
    expect(await exists('WorkOrders', held.id)).toBe(false);
    expect(await exists('TrackingSessions', session)).toBe(false);
  });

  it('every foreign key pointing at a retention-managed table is one that retention handles', async () => {
    const rows = await sql`
      select "child".relname as "child", "col".attname as "column", "parent".relname as "parent"
      from pg_constraint as "fk"
      join pg_class as "child" on "child".oid = "fk".conrelid
      join pg_class as "parent" on "parent".oid = "fk".confrelid
      join pg_namespace as "ns" on "ns".oid = "parent".relnamespace
      cross join lateral unnest("fk".conkey) as "key"("attnum")
      join pg_attribute as "col" on "col".attrelid = "fk".conrelid and "col".attnum = "key"."attnum"
      where "fk".contype = 'f' and "ns".nspname = current_schema() and "parent".relname in ${sql(RETENTION_FK_TARGETS)}`;

    expect(rows.map((r) => `${r.child}.${r.column} -> ${r.parent}`).sort()).toEqual(HANDLED_FOREIGN_KEYS);
  });

  it('every foreign key pointing at a retention-managed table has an index led by its column', async () => {
    const rows = await sql`
      select "child".relname as "child", "col".attname as "column", "parent".relname as "parent"
      from pg_constraint as "fk"
      join pg_class as "child" on "child".oid = "fk".conrelid
      join pg_class as "parent" on "parent".oid = "fk".confrelid
      join pg_namespace as "ns" on "ns".oid = "parent".relnamespace
      join pg_attribute as "col" on "col".attrelid = "fk".conrelid and "col".attnum = "fk".conkey[1]
      where "fk".contype = 'f' and "ns".nspname = current_schema() and "parent".relname in ${sql(RETENTION_FK_TARGETS)}
        and not exists (
          select 1 from pg_index as "ix"
          where "ix".indrelid = "fk".conrelid and "ix".indkey[0] = "fk".conkey[1]
        )`;

    expect(rows.map((r) => `${r.child}.${r.column} -> ${r.parent}`).sort()).toEqual([]);
  });
});
