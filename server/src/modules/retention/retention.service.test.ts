import { Logger } from '@nestjs/common';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../../db/db.types';
import { RETENTION_BATCH_SIZE, RETENTION_MAX_BATCHES } from './retention-rules';
import { RetentionService } from './retention.service';

it('yields to the next table after the batch limit even when rows are still due', async () => {
  const dialect = new PgDialect();
  const fullBatches = vi.fn();
  const nextTable = vi.fn();
  const execute = async (query: SQL) => {
    const statement = dialect.sqlToQuery(query).sql;
    if (statement.includes('delete from "IntegrationCallLogs"')) {
      fullBatches();
      return [{ n: RETENTION_BATCH_SIZE }];
    }
    if (statement.includes('delete from "IntegrationInbox"')) nextTable();
    return [];
  };
  const db = {
    execute: vi.fn().mockResolvedValueOnce([{ now: '2026-11-27T00:00:00.000Z' }]).mockResolvedValue([]),
    transaction: (run: (tx: { execute: typeof execute }) => Promise<unknown>) => run({ execute }),
  } as unknown as DrizzleDB;
  const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

  try {
    const report = await new RetentionService(db).apply();
    expect(fullBatches).toHaveBeenCalledTimes(RETENTION_MAX_BATCHES);
    expect(nextTable).toHaveBeenCalledOnce();
    expect(report.tables[0]).toMatchObject({ table: 'IntegrationCallLogs', rows: RETENTION_BATCH_SIZE * RETENTION_MAX_BATCHES });
    expect(report.tables.every((table) => table.error === undefined)).toBe(true);
  } finally {
    log.mockRestore();
  }
});

it('plan() reports the counts the database returns and zero for a count query that returns no row', async () => {
  const dialect = new PgDialect();
  const planWith = (counted: boolean) => {
    const execute = async (query: SQL) => {
      const statement = dialect.sqlToQuery(query).sql;
      if (statement.includes('select now()')) return [{ now: '2026-11-27T00:00:00.000Z' }];
      if (!counted || statement.includes('pg_inherits')) return [];
      if (statement.includes('"workOrders"')) return [{ workOrders: 2, events: 5, sessions: 1 }];
      return [{ n: 4 }];
    };
    return new RetentionService({ execute } as unknown as DrizzleDB).plan();
  };

  const counted = await planWith(true);
  expect(counted.tables.find((t) => t.table === 'Alerts')).toEqual({ table: 'Alerts', rows: 4, partitions: [] });
  expect(counted.tables.find((t) => t.table === 'WorkOrders')).toEqual({
    table: 'WorkOrders',
    rows: 2,
    partitions: [],
    cascaded: { BookingJobs: 2, WorkOrderEvents: 5, TrackingSessions: 1 },
  });
  expect(counted.tables.find((t) => t.table === 'GpsLocations')).toEqual({
    table: 'GpsLocations',
    rows: 4,
    partitions: [],
    partitionRows: 0,
  });

  const empty = await planWith(false);
  expect(empty.tables.every((t) => t.rows === 0 && t.error === undefined)).toBe(true);
  expect(empty.tables.find((t) => t.table === 'WorkOrders')?.cascaded).toEqual({
    BookingJobs: 0,
    WorkOrderEvents: 0,
    TrackingSessions: 0,
  });
});
