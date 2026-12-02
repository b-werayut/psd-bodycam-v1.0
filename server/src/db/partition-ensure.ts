import { sql } from 'drizzle-orm';
import type { DrizzleExecutor } from './db.types';
import { monthlyPartitionsAhead, partitionName } from './partitions';

const PARTITIONED = [
  { table: 'GpsLocations', key: 'RecordedAt' },
  { table: 'AuditLogs', key: 'OccurredAt' },
] as const;

export const PARTITION_MONTHS_AHEAD = 2;

export type PartitionEnsureResult = { created: string[]; blocked: string[] };

export async function ensureMonthlyPartitions(
  db: DrizzleExecutor,
  now: Date,
  log: { error(message: string): void },
): Promise<PartitionEnsureResult> {
  const created: string[] = [];
  const blocked: string[] = [];
  for (const { table, key } of PARTITIONED) {
    for (const month of monthlyPartitionsAhead(now, PARTITION_MONTHS_AHEAD)) {
      const name = partitionName(table, month.suffix);
      const found = await db.execute(sql`select 1 from pg_class where relname = ${name}`);
      if (found.length > 0) continue;

      const stray = await db.execute(
        sql`select 1 from ${sql.identifier(`${table}_default`)}
            where ${sql.identifier(key)} >= ${month.from}::timestamptz and ${sql.identifier(key)} < ${month.to}::timestamptz
            limit 1`,
      );
      if (stray.length > 0) {
        blocked.push(name);
        log.error(
          `Cannot create partition ${name}: ${table}_default already has rows of that month - ` +
            `move the rows out of ${table}_default first, then rerun this job`,
        );
        continue;
      }
      await db.execute(
        sql`create table if not exists ${sql.identifier(name)} partition of ${sql.identifier(table)}
            for values from (${sql.raw(`'${month.from}'`)}) to (${sql.raw(`'${month.to}'`)})`,
      );
      created.push(name);
    }
  }
  return { created, blocked };
}
