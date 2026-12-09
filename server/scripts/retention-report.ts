import 'dotenv/config';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/db/schema';
import type { DrizzleDB } from '../src/db/db.types';
import { RetentionService, type RetentionReport } from '../src/modules/retention/retention.service';

const USAGE = `Usage: npm run retention:report [-- --apply]
No argument: print what would be deleted and change nothing. --apply: delete for real.
Exit codes: 0 ok, 1 a table failed or runtime failure, 2 bad arguments.`;

class UsageError extends Error {}

const CUTOFF_NAMES: Record<string, string> = {
  IntegrationCallLogs: 'callLogs',
  IntegrationInbox: 'inbox',
  Alerts: 'alerts',
  DeviceStatusHistory: 'statusHistory',
  TalkSessions: 'streams',
  StreamingSessions: 'streams',
  EvidenceExports: 'evidenceExports',
  WorkOrders: 'workOrders',
  TrackingSessions: 'sessions',
  GpsLocations: 'gpsPartitionBefore',
  AuditLogs: 'auditPartitionBefore',
};

function parseArgs(argv: string[]): { apply: boolean } {
  let apply = false;
  for (const flag of argv) {
    if (flag === '--apply') apply = true;
    else throw new UsageError(`unexpected argument ${flag}`);
  }
  return { apply };
}

function describeCascaded(cascaded: Record<string, number> | undefined): string {
  if (!cascaded) return '-';
  return Object.entries(cascaded)
    .map(([table, rows]) => `${table} ${rows}`)
    .join(', ');
}

function printReport(report: RetentionReport, apply: boolean): void {
  const rows = report.tables.map((result) => ({
    table: result.table,
    rows: String(result.rows),
    'cascaded rows': describeCascaded(result.cascaded),
    partitions: result.partitions.join(', ') || '-',
    'partition rows (estimate)': result.partitionRows === undefined ? '-' : `~${result.partitionRows}`,
    cutoff: report.cutoffs[CUTOFF_NAMES[result.table] ?? ''] ?? '-',
    error: result.error ?? '',
  }));
  const columns = ['table', 'rows', 'cascaded rows', 'partitions', 'partition rows (estimate)', 'cutoff'] as const;
  const widths = columns.map((column) => Math.max(column.length, ...rows.map((row) => row[column].length)));
  const line = (cells: string[]) => cells.map((cell, i) => cell.padEnd(widths[i]!)).join('  ');
  console.log(`Retention ${apply ? 'apply' : 'plan'} at ${report.now}`);
  console.log(line([...columns]));
  for (const row of rows) console.log(line(columns.map((column) => row[column])));
  console.log('cascaded rows: booking jobs, events and attached sessions deleted together with their work orders.');
  console.log('partition rows (estimate): pg_class.reltuples of the partitions to drop; 0 for a never-analyzed partition.');
  for (const row of rows) if (row.error) console.log(`ERROR ${row.table}: ${row.error}`);
}

async function main(): Promise<number> {
  const { apply } = parseArgs(process.argv.slice(2));
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set (server/.env)');
  const client = postgres(url, { max: 2 });
  try {
    const db = drizzle(client, { schema }) as unknown as DrizzleDB;
    const service = new RetentionService(db);
    if (apply) {
      const [row] = await client<{ name: string }[]>`select current_database() as name`;
      console.log(`Applying retention to database ${row?.name}`);
    }
    const report = apply ? await service.apply() : await service.plan();
    printReport(report, apply);
    return report.tables.some((result) => result.error) ? 1 : 0;
  } finally {
    await client.end();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    if (error instanceof UsageError) {
      console.error(`${error.message}\n${USAGE}`);
      process.exit(2);
    }
    console.error(`retention:report failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
