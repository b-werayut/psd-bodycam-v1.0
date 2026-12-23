import type { Logger } from '@nestjs/common';
import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { DrizzleDB } from '../../db/db.types';
import { evidenceStorage } from './evidence-storage';
import { markExportExpired, type ExportJobKind } from './export-job-store';
import { errorCodeOf, errorName } from '../../common/errors/describe-error';

export const STALE_PART_MS = 3_600_000;

function errorCode(error: unknown): string {
  return errorCodeOf(error) ?? errorName(error);
}

export async function removeFileLogged(path: string, logger: Logger, what: string): Promise<boolean> {
  try {
    await rm(path, { force: true });
    return true;
  } catch (error) {
    logger.warn(`Could not delete ${what}: ${errorCode(error)}`);
    return false;
  }
}

export async function expireExportFiles(
  db: DrizzleDB,
  kind: ExportJobKind,
  rows: readonly { id: bigint; filePath: string | null }[],
  logger: Logger,
): Promise<number> {
  const storage = evidenceStorage();
  let expired = 0;
  for (const row of rows) {
    if (row.filePath) {
      let absolute: string | null = null;
      try {
        absolute = storage.absolute(row.filePath);
      } catch {
        logger.warn(`Stored path of ${kind.label} ${row.id} is outside the storage root, so the file is left alone`);
      }
      if (absolute && !(await removeFileLogged(absolute, logger, `file of ${kind.label} ${row.id}`))) continue;
    }
    if (await markExportExpired(db, kind.table, row.id)) expired += 1;
  }
  return expired;
}

export async function removeStaleParts(dir: string, now: Date, logger: Logger): Promise<void> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (!name.endsWith('.part')) continue;
    const path = join(dir, name);
    let stale: boolean;
    try {
      const info = await stat(path);
      stale = info.isFile() && now.getTime() - info.mtimeMs > STALE_PART_MS;
    } catch {
      continue;
    }
    if (stale) await removeFileLogged(path, logger, `stale partial file ${name}`);
  }
}
