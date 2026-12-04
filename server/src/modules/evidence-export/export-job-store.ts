import { and, eq, lt, lte } from 'drizzle-orm';
import type { DrizzleDB } from '../../db/db.types';
import { EvidenceExports, GpsExports } from '../../db/schema';
import type { ExportJobLimits } from './export-job-env';
import { EXPORT_JOB_STATUS } from './export-job-status';

export type ExportJobTable = typeof EvidenceExports | typeof GpsExports;

export type ExportJobKind = {
  table: ExportJobTable;
  queueName: string;
  label: string;
  jobId: (id: bigint) => string;
  limits: () => ExportJobLimits;
  fileDir: () => string;
};

export const STUCK_EXPORT_MESSAGE = 'งานค้าง ให้สั่งใหม่';

export async function failStuckExports(db: DrizzleDB, table: ExportJobTable, cutoff: Date): Promise<bigint[]> {
  const rows = await db
    .update(table)
    .set({ Status: EXPORT_JOB_STATUS.FAILED, ErrorMessage: STUCK_EXPORT_MESSAGE, CompletedAt: new Date() })
    .where(and(eq(table.Status, EXPORT_JOB_STATUS.PROCESSING), lt(table.StartedAt, cutoff)))
    .returning({ id: table.Id });
  return rows.map((r) => r.id);
}

export async function queuedExportIds(db: DrizzleDB, table: ExportJobTable, createdBefore?: Date): Promise<bigint[]> {
  const rows = await db
    .select({ id: table.Id })
    .from(table)
    .where(and(eq(table.Status, EXPORT_JOB_STATUS.QUEUED), createdBefore ? lt(table.CreatedAt, createdBefore) : undefined))
    .orderBy(table.Id);
  return rows.map((r) => r.id);
}

export function readyExportsExpiredBy(
  db: DrizzleDB,
  table: ExportJobTable,
  now: Date,
): Promise<{ id: bigint; filePath: string | null }[]> {
  return db
    .select({ id: table.Id, filePath: table.FilePath })
    .from(table)
    .where(and(eq(table.Status, EXPORT_JOB_STATUS.READY), lte(table.ExpiresAt, now)));
}

export async function markExportExpired(db: DrizzleDB, table: ExportJobTable, id: bigint): Promise<boolean> {
  const rows = await db
    .update(table)
    .set({ Status: EXPORT_JOB_STATUS.EXPIRED })
    .where(and(eq(table.Id, id), eq(table.Status, EXPORT_JOB_STATUS.READY)))
    .returning({ id: table.Id });
  return rows.length > 0;
}

export async function markExportFailed(db: DrizzleDB, table: ExportJobTable, id: bigint, message: string): Promise<void> {
  await db
    .update(table)
    .set({ Status: EXPORT_JOB_STATUS.FAILED, ErrorMessage: message, CompletedAt: new Date() })
    .where(and(eq(table.Id, id), eq(table.Status, EXPORT_JOB_STATUS.PROCESSING)));
}
