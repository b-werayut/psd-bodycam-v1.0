import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB, DrizzleExecutor, DrizzleTx } from '../../db/db.types';
import {
  partitionsToDrop,
  RETENTION_BATCH_SIZE,
  RETENTION_MAX_BATCHES,
  retentionCutoffs,
  splitByUpperBound,
  type RetentionCutoffs,
} from './retention-rules';
import { isRecord } from '../../common/validation/record';
import { firstRow, present } from '../../common/validation/present';
import { errorMessage } from '../../common/errors/describe-error';

export type RetentionTableResult = {
  table: string;
  rows: number;
  partitions: string[];
  partitionRows?: number;
  cascaded?: Record<string, number>;
  error?: string;
};

export type RetentionReport = { now: string; cutoffs: Record<string, string>; tables: RetentionTableResult[] };

export const RETENTION_TABLES = [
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
] as const;

export type RetentionTable = (typeof RETENTION_TABLES)[number];

type Mode = 'plan' | 'apply';
type Due = (table: SQLWrapper, cutoffs: RetentionCutoffs) => SQL;
type BatchOutcome = { deleted: number; more: boolean; cascaded?: ReturnType<typeof noCascade> };
type PartitionInfo = { name: string; upperBound: Date | null; estimatedRows: number };
type PartitionedTable = Extract<RetentionTable, 'GpsLocations' | 'AuditLogs'>;
type BatchTable = Exclude<RetentionTable, PartitionedTable | 'WorkOrders' | 'TrackingSessions' | 'RefreshTokens'>;

const ROWS_PER_RUN = RETENTION_BATCH_SIZE * RETENTION_MAX_BATCHES;
const PARTITION_LOCK_TIMEOUT = sql`set local lock_timeout = '3s'`;

const UPPER_BOUND_PATTERN = "TO \\('([^']+)'\\)";

const INBOX_PROCESSED = 2;
const INBOX_IGNORED = 4;
const EXPORT_FAILED = 4;
const EXPORT_EXPIRED = 5;
const WORK_ORDER_CLOSED = 2;
const WORK_ORDER_CANCELLED = 3;

const at = (value: Date) => sql`${value.toISOString()}::timestamptz`;
const fullBatch = (deleted: number): BatchOutcome => ({ deleted, more: deleted === RETENTION_BATCH_SIZE });
const idArray = (ids: string[]) => sql`${`{${ids.join(',')}}`}::bigint[]`;

const talkDue: Due = (t, c) => sql`${t}."RequestedAt" < ${at(c.streams)} and ${t}."EndedAt" is not null`;

const streamDue: Due = (t, c) => sql`${t}."RequestedAt" < ${at(c.streams)} and ${t}."EndedAt" is not null
  and not exists (
    select 1 from "TalkSessions" as "talk"
    where "talk"."StreamingSessionId" = ${t}."Id" and not (${talkDue(sql.identifier('talk'), c)})
  )`;

const noTalkLeft = (t: SQLWrapper) =>
  sql`not exists (select 1 from "TalkSessions" as "talk" where "talk"."StreamingSessionId" = ${t}."Id")`;

const hasNewerClosedSession = (s: SQLWrapper) => sql`exists (
    select 1 from "TrackingSessions" as "newer"
    where "newer"."DeviceId" = ${s}."DeviceId" and "newer"."EndedAt" is not null and "newer"."StartedAt" > ${s}."StartedAt"
  )`;

const workOrderDue: Due = (t, c) => sql`${t}."Status" in (${WORK_ORDER_CLOSED}, ${WORK_ORDER_CANCELLED})
  and ${t}."ClosedAt" < ${at(c.workOrders)}
  and not exists (
    select 1 from "TrackingSessions" as "held"
    where "held"."WorkOrderId" = ${t}."Id"
      and ("held"."EndedAt" is null or not ${hasNewerClosedSession(sql.identifier('held'))})
  )`;

const sessionDue: Due = (t, c) =>
  sql`${t}."WorkOrderId" is null and ${t}."EndedAt" < ${at(c.sessions)} and ${hasNewerClosedSession(t)}`;

const refreshTokenDue: Due = (t, c) => sql`${t}."ExpiresAt" < ${at(c.refreshTokens)}`;

const noCascade = () => ({ BookingJobs: 0, WorkOrderEvents: 0, TrackingSessions: 0 });

const BATCH_TABLES: Record<BatchTable, { due: Due; guard?: (t: SQLWrapper) => SQL }> = {
  IntegrationCallLogs: { due: (t, c) => sql`${t}."OccurredAt" < ${at(c.callLogs)}` },
  IntegrationInbox: {
    due: (t, c) =>
      sql`${t}."ReceivedAt" < ${at(c.inbox)} and ${t}."Status" in (${INBOX_PROCESSED}, ${INBOX_IGNORED})`,
  },
  Alerts: { due: (t, c) => sql`${t}."OccurredAt" < ${at(c.alerts)}` },
  Notifications: { due: (t, c) => sql`${t}."CreatedAt" < ${at(c.notifications)}` },
  AuthCodeRequests: { due: (t, c) => sql`${t}."CreatedAt" < ${at(c.authCodeRequests)}` },
  DeviceStatusHistory: { due: (t, c) => sql`${t}."ObservedAt" < ${at(c.statusHistory)}` },
  TalkSessions: { due: talkDue },
  StreamingSessions: { due: streamDue, guard: noTalkLeft },
  EvidenceExports: {
    due: (t, c) =>
      sql`${t}."RequestedAt" < ${at(c.evidenceExports)} and ${t}."Status" in (${EXPORT_FAILED}, ${EXPORT_EXPIRED})`,
  },
  GpsExports: {
    due: (t, c) =>
      sql`${t}."RequestedAt" < ${at(c.gpsExports)} and ${t}."Status" in (${EXPORT_FAILED}, ${EXPORT_EXPIRED})`,
  },
};

const PARTITIONED: Record<PartitionedTable, { key: string; primaryKey: string[]; before: (c: RetentionCutoffs) => Date }> =
  {
    GpsLocations: { key: 'RecordedAt', primaryKey: ['DeviceId', 'RecordedAt'], before: (c) => c.gpsPartitionBefore },
    AuditLogs: { key: 'OccurredAt', primaryKey: ['OccurredAt', 'Id'], before: (c) => c.auditPartitionBefore },
  };

async function affected(executor: DrizzleExecutor, statement: SQL): Promise<number> {
  const [row] = await executor.execute<{ n: number }>(
    sql`with "affected" as (${statement} returning 1) select count(*)::int as "n" from "affected"`,
  );
  return Number(row?.n ?? 0);
}

async function deleteSessions(tx: DrizzleTx, ids: string[], stillDue: SQL): Promise<number> {
  if (ids.length === 0) return 0;
  const sessions = idArray(ids);
  await tx.execute(sql`
    update "TrackingSessions" set "PrevSessionId" = null
    where "PrevSessionId" = any(${sessions}) and "Id" <> all(${sessions})`);
  await tx.execute(sql`update "Alerts" set "TrackingSessionId" = null where "TrackingSessionId" = any(${sessions})`);
  await tx.execute(
    sql`update "WorkOrderEvents" set "TrackingSessionId" = null where "TrackingSessionId" = any(${sessions})`,
  );
  const deleted = await affected(tx, sql`delete from "TrackingSessions" where "Id" = any(${sessions}) and ${stillDue}`);
  if (deleted !== ids.length) {
    throw new Error(`TrackingSessions changed during a batch (${deleted} of ${ids.length} still due), batch rolled back`);
  }
  return deleted;
}

function reasonOf(error: unknown): string {
  const cause = isRecord(error) ? error.cause : null;
  if (cause instanceof Error) return cause.message;
  return errorMessage(error);
}

function describeCounts(counts: Record<string, number>): string {
  return Object.entries(counts)
    .map(([table, rows]) => `${table} ${rows}`)
    .join(', ');
}

function describeApplied(result: RetentionTableResult, elapsedMs: number): string {
  const cascaded = result.cascaded ? `, along with ${describeCounts(result.cascaded)}` : '';
  const dropped =
    result.partitions.length > 0
      ? ` and dropped ${result.partitions.join(', ')} (about ${result.partitionRows} rows)`
      : '';
  return `Retention ${result.table}: deleted ${result.rows} rows${dropped} in ${elapsedMs} ms${cascaded}`;
}

function addCascaded(result: RetentionTableResult, cascaded: BatchOutcome['cascaded']): void {
  if (!cascaded) return;
  const total: Record<string, number> = (result.cascaded ??= noCascade());
  for (const [table, rows] of Object.entries(cascaded)) total[table] = present(total[table], table) + rows;
}

@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);

  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  plan(): Promise<RetentionReport> {
    return this.run('plan');
  }

  apply(): Promise<RetentionReport> {
    return this.run('apply');
  }

  private async run(mode: Mode): Promise<RetentionReport> {
    const clock = firstRow(await this.db.execute<{ now: string }>(sql`select now() as "now"`));
    const now = new Date(clock.now);
    const cutoffs = retentionCutoffs(now);
    const tables: RetentionTableResult[] = [];
    for (const table of RETENTION_TABLES) {
      const result: RetentionTableResult = { table, rows: 0, partitions: [] };
      const startedAt = Date.now();
      try {
        await this.runTable(table, mode, cutoffs, result);
        if (mode === 'apply') this.logger.log(describeApplied(result, Date.now() - startedAt));
      } catch (error) {
        result.error = reasonOf(error);
        this.logger.error(`Retention ${mode} failed on ${table} after ${result.rows} rows: ${result.error}`);
      }
      tables.push(result);
    }
    return {
      now: now.toISOString(),
      cutoffs: Object.fromEntries(Object.entries(cutoffs).map(([name, value]) => [name, value.toISOString()])),
      tables,
    };
  }

  private runTable(
    table: RetentionTable,
    mode: Mode,
    cutoffs: RetentionCutoffs,
    result: RetentionTableResult,
  ): Promise<void> {
    switch (table) {
      case 'WorkOrders':
        return this.workOrders(mode, cutoffs, result);
      case 'TrackingSessions':
        return this.trackingSessions(mode, cutoffs, result);
      case 'RefreshTokens':
        return this.refreshTokens(mode, cutoffs, result);
      case 'GpsLocations':
      case 'AuditLogs':
        return this.partitioned(table, mode, cutoffs, result);
      case 'Alerts':
      case 'AuthCodeRequests':
      case 'DeviceStatusHistory':
      case 'EvidenceExports':
      case 'GpsExports':
      case 'IntegrationCallLogs':
      case 'IntegrationInbox':
      case 'Notifications':
      case 'StreamingSessions':
      case 'TalkSessions':
        return this.batchTable(table, mode, cutoffs, result);
    }
  }

  private async batchTable(
    table: BatchTable,
    mode: Mode,
    cutoffs: RetentionCutoffs,
    result: RetentionTableResult,
  ): Promise<void> {
    const t = sql.identifier(table);
    const { due, guard } = BATCH_TABLES[table];
    if (mode === 'plan') {
      result.rows = await this.countDue(t, due(t, cutoffs));
      return;
    }
    const target = guard ? sql`${due(t, cutoffs)} and ${guard(t)}` : due(t, cutoffs);
    await this.inBatches(result, async (tx) =>
      fullBatch(
        await affected(
          tx,
          sql`delete from ${t}
              where "Id" in (select "Id" from ${t} where ${target} order by "Id" limit ${RETENTION_BATCH_SIZE})
                and ${target}`,
        ),
      ),
    );
  }

  private async refreshTokens(mode: Mode, cutoffs: RetentionCutoffs, result: RetentionTableResult): Promise<void> {
    const t = sql.identifier('RefreshTokens');
    const due = refreshTokenDue(t, cutoffs);
    if (mode === 'plan') {
      result.rows = await this.countDue(t, due);
      return;
    }
    await this.inBatches(result, async (tx) => {
      const picked = await tx.execute<{ Id: string }>(
        sql`select "Id" from ${t} where ${due} order by "Id" limit ${RETENTION_BATCH_SIZE}`,
      );
      const tokens = idArray(picked.map((row) => String(row.Id)));
      await tx.execute(sql`
        update "RefreshTokens" set "ReplacedByTokenId" = null
        where "ReplacedByTokenId" = any(${tokens}) and "Id" <> all(${tokens})`);
      return fullBatch(await affected(tx, sql`delete from "RefreshTokens" where "Id" = any(${tokens})`));
    });
  }

  private async workOrders(mode: Mode, cutoffs: RetentionCutoffs, result: RetentionTableResult): Promise<void> {
    result.cascaded = noCascade();
    if (mode === 'plan') {
      await this.planWorkOrders(cutoffs, result);
      return;
    }
    await this.inBatches(result, (tx) => this.workOrderBatch(tx, cutoffs));
  }

  private async planWorkOrders(cutoffs: RetentionCutoffs, result: RetentionTableResult): Promise<void> {
    const [row] = await this.db.execute<{ workOrders: number; events: number; sessions: number }>(sql`
      with "due" as (
        select "Id" from "WorkOrders"
        where ${workOrderDue(sql.identifier('WorkOrders'), cutoffs)}
        order by "Id" limit ${ROWS_PER_RUN}
      )
      select
        (select count(*)::int from "due") as "workOrders",
        (select count(*)::int from "WorkOrderEvents" where "WorkOrderId" in (select "Id" from "due")) as "events",
        (select count(*)::int from "TrackingSessions" where "WorkOrderId" in (select "Id" from "due")) as "sessions"`);
    result.rows = Number(row?.workOrders ?? 0);
    result.cascaded = {
      BookingJobs: result.rows,
      WorkOrderEvents: Number(row?.events ?? 0),
      TrackingSessions: Number(row?.sessions ?? 0),
    };
  }

  private async workOrderBatch(tx: DrizzleTx, cutoffs: RetentionCutoffs): Promise<BatchOutcome> {
    const t = sql.identifier('WorkOrders');
    const picked = await tx.execute<{ Id: string; BookingJobId: string }>(sql`
      select "Id", "BookingJobId" from "WorkOrders"
      where ${workOrderDue(t, cutoffs)}
      order by "Id" limit ${RETENTION_BATCH_SIZE}`);
    if (picked.length === 0) return { deleted: 0, more: false };
    const more = picked.length === RETENTION_BATCH_SIZE;
    await tx.execute(sql`
      select 1 from "BookingJobs"
      where "Id" = any(${idArray(picked.map((row) => String(row.BookingJobId)))})
      order by "Id" for update`);
    const locked = await tx.execute<{ Id: string; BookingJobId: string }>(sql`
      select "Id", "BookingJobId" from "WorkOrders"
      where "Id" = any(${idArray(picked.map((row) => String(row.Id)))}) and ${workOrderDue(t, cutoffs)}
      order by "Id" for update`);
    if (locked.length === 0) return { deleted: 0, more };
    const workOrders = idArray(locked.map((row) => String(row.Id)));
    const jobs = idArray(locked.map((row) => String(row.BookingJobId)));
    const sessionTable = sql.identifier('TrackingSessions');
    const attachedDue = sql`${sessionTable}."WorkOrderId" = any(${workOrders}) and ${sessionTable}."EndedAt" is not null
      and ${hasNewerClosedSession(sessionTable)}`;
    const attached = await tx.execute<{ Id: string }>(sql`select "Id" from "TrackingSessions" where ${attachedDue}`);
    const sessions = await deleteSessions(
      tx,
      attached.map((row) => String(row.Id)),
      attachedDue,
    );
    const events = await affected(tx, sql`delete from "WorkOrderEvents" where "WorkOrderId" = any(${workOrders})`);
    await tx.execute(sql`update "Alerts" set "WorkOrderId" = null where "WorkOrderId" = any(${workOrders})`);
    await tx.execute(sql`update "Alerts" set "BookingJobId" = null where "BookingJobId" = any(${jobs})`);
    await tx.execute(sql`update "EvidenceExports" set "WorkOrderId" = null where "WorkOrderId" = any(${workOrders})`);
    await tx.execute(sql`update "WorkOrderEvents" set "BookingJobId" = null where "BookingJobId" = any(${jobs})`);
    const deleted = await affected(
      tx,
      sql`delete from "WorkOrders" where "Id" = any(${workOrders}) and ${workOrderDue(t, cutoffs)}`,
    );
    if (deleted !== locked.length) {
      throw new Error(`WorkOrders changed during a batch (${deleted} of ${locked.length} still due), batch rolled back`);
    }
    const bookingJobs = await affected(tx, sql`delete from "BookingJobs" where "Id" = any(${jobs})`);
    return {
      deleted,
      more,
      cascaded: { BookingJobs: bookingJobs, WorkOrderEvents: events, TrackingSessions: sessions },
    };
  }

  private async trackingSessions(mode: Mode, cutoffs: RetentionCutoffs, result: RetentionTableResult): Promise<void> {
    const t = sql.identifier('TrackingSessions');
    if (mode === 'plan') {
      result.rows = await this.countDue(t, sessionDue(t, cutoffs));
      return;
    }
    await this.inBatches(result, async (tx) => {
      const picked = await tx.execute<{ Id: string }>(sql`
        select "Id" from "TrackingSessions"
        where ${sessionDue(t, cutoffs)}
        order by "Id" limit ${RETENTION_BATCH_SIZE}`);
      return fullBatch(
        await deleteSessions(
          tx,
          picked.map((row) => String(row.Id)),
          sessionDue(t, cutoffs),
        ),
      );
    });
  }

  private async partitioned(
    table: PartitionedTable,
    mode: Mode,
    cutoffs: RetentionCutoffs,
    result: RetentionTableResult,
  ): Promise<void> {
    const spec = PARTITIONED[table];
    const before = spec.before(cutoffs);
    const fallback = sql.identifier(`${table}_default`);
    const due = sql`${sql.identifier(spec.key)} < ${at(before)}`;
    const droppable = await this.droppablePartitions(table, before);
    const estimatedRows = (partitions: string[]) =>
      partitions.reduce((sum, name) => sum + (droppable.estimatedRows.get(name) ?? 0), 0);
    result.partitionRows = 0;
    if (mode === 'plan') {
      result.rows = await this.countDue(fallback, due);
      result.partitions = droppable.drop;
      result.partitionRows = estimatedRows(droppable.drop);
      return;
    }
    const key = sql.join(
      spec.primaryKey.map((column) => sql.identifier(column)),
      sql`, `,
    );
    await this.inBatches(result, async (tx) =>
      fullBatch(
        await affected(
          tx,
          sql`delete from ${fallback}
              where (${key}) in (select ${key} from ${fallback} where ${due} order by ${key} limit ${RETENTION_BATCH_SIZE})
                and ${due}`,
        ),
      ),
    );
    for (const name of droppable.drop) {
      await this.dropPartition(table, name);
      result.partitions.push(name);
      result.partitionRows = estimatedRows(result.partitions);
    }
  }

  private async droppablePartitions(
    table: PartitionedTable,
    before: Date,
  ): Promise<{ drop: string[]; estimatedRows: Map<string, number> }> {
    const partitions = await this.partitionsOf(table);
    const candidates = partitionsToDrop(
      partitions.map((p) => p.name),
      table,
      before,
    );
    const { drop, skipped } = splitByUpperBound(
      candidates,
      new Map(partitions.map((p) => [p.name, p.upperBound])),
      before,
    );
    for (const name of skipped) {
      this.logger.warn(
        `Retention ${table}: partition ${name} is named for an old month but its range does not end by ${before.toISOString()}, not dropped`,
      );
    }
    return { drop, estimatedRows: new Map(partitions.map((p) => [p.name, p.estimatedRows])) };
  }

  private async dropPartition(table: PartitionedTable, name: string): Promise<void> {
    try {
      await this.db.transaction(async (tx) => {
        await tx.execute(PARTITION_LOCK_TIMEOUT);
        await tx.execute(sql`alter table ${sql.identifier(table)} detach partition ${sql.identifier(name)}`);
        await tx.execute(sql`drop table ${sql.identifier(name)}`);
      });
    } catch (error) {
      throw new Error(`Could not drop partition ${name}: ${reasonOf(error)}`);
    }
  }

  private async partitionsOf(table: PartitionedTable): Promise<PartitionInfo[]> {
    const rows = await this.db.execute<{ name: string; upperBoundMs: number | null; estimatedRows: number }>(sql`
      select "child".relname as "name",
        (extract(epoch from
          (regexp_match(pg_get_expr("child".relpartbound, "child".oid), ${UPPER_BOUND_PATTERN}))[1]::timestamptz
        ) * 1000)::float8 as "upperBoundMs",
        greatest("child".reltuples, 0)::float8 as "estimatedRows"
      from pg_inherits as "inh"
      join pg_class as "child" on "child".oid = "inh".inhrelid
      join pg_class as "parent" on "parent".oid = "inh".inhparent
      join pg_namespace as "ns" on "ns".oid = "parent".relnamespace
      where "parent".relname = ${table} and "ns".nspname = current_schema()`);
    return rows.map((row) => ({
      name: row.name,
      upperBound: row.upperBoundMs === null ? null : new Date(Number(row.upperBoundMs)),
      estimatedRows: Math.round(Number(row.estimatedRows)),
    }));
  }

  private async countDue(table: SQLWrapper, condition: SQL): Promise<number> {
    const [row] = await this.db.execute<{ n: number }>(
      sql`select count(*)::int as "n" from (select 1 from ${table} where ${condition} limit ${ROWS_PER_RUN}) as "due"`,
    );
    return Number(row?.n ?? 0);
  }

  private async inBatches(result: RetentionTableResult, batch: (tx: DrizzleTx) => Promise<BatchOutcome>): Promise<void> {
    for (let round = 0; round < RETENTION_MAX_BATCHES; round++) {
      const { deleted, more, cascaded } = await this.db.transaction(batch);
      result.rows += deleted;
      addCascaded(result, cascaded);
      if (!more) return;
    }
  }
}
