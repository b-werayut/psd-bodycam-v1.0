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
