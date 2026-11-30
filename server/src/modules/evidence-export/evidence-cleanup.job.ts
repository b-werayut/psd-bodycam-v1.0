import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { Queue } from 'bullmq';
import { and, eq, lt, lte } from 'drizzle-orm';
import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { EvidenceExportJob } from '../../common/queue/queue.constants';
import { EVIDENCE_EXPORT_QUEUE } from '../../common/queue/queue.module';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { EvidenceExports } from '../../db/schema';
import { evidenceExportEnv } from './evidence-export-env';
import { failStuckProcessing } from './evidence-export-recovery';
import { EVIDENCE_EXPORT_STATUS } from './evidence-export-rules';
import { evidenceStorage } from './evidence-storage';

export const EVIDENCE_CLEANUP_INTERVAL_MS = 60_000;
export const STALE_PART_MS = 3_600_000;
export const STUCK_GRACE_MS = 5 * 60_000;
export const REQUEUE_AFTER_MS = 2 * 60_000;

@Injectable()
export class EvidenceCleanupJob implements OnApplicationBootstrap, BeforeApplicationShutdown, OnApplicationShutdown {
  private readonly logger = new Logger(EvidenceCleanupJob.name);
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private running: Promise<unknown> | null = null;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    @Inject(EVIDENCE_EXPORT_QUEUE) private readonly queue: Queue<EvidenceExportJob> | null = null,
  ) {}

  onApplicationBootstrap(): void {
    this.schedule(0);
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  async purgeExpired(now: Date = new Date()): Promise<number> {
    const storage = evidenceStorage();
    const due = await this.db
      .select({ id: EvidenceExports.Id, filePath: EvidenceExports.FilePath })
      .from(EvidenceExports)
      .where(and(eq(EvidenceExports.Status, EVIDENCE_EXPORT_STATUS.READY), lte(EvidenceExports.ExpiresAt, now)));

    let expired = 0;
    for (const row of due) {
      if (row.filePath) {
        let absolute: string | null = null;
        try {
          absolute = storage.absolute(row.filePath);
        } catch {
          this.logger.warn(`Evidence export ${row.id} has a stored path outside the storage root - file left alone`);
        }
        if (absolute) {
          try {
            await rm(absolute, { force: true });
          } catch (error) {
            this.logger.warn(
              `Could not delete file of evidence export ${row.id}: ${(error as NodeJS.ErrnoException).code ?? 'error'}`,
            );
            continue;
          }
        }
      }
      const result = await this.db
        .update(EvidenceExports)
        .set({ Status: EVIDENCE_EXPORT_STATUS.EXPIRED })
        .where(and(eq(EvidenceExports.Id, row.id), eq(EvidenceExports.Status, EVIDENCE_EXPORT_STATUS.READY)))
        .returning({ id: EvidenceExports.Id });
      expired += result.length;
    }

    const stuck = await failStuckProcessing(this.db, new Date(now.getTime() - evidenceExportEnv().timeoutMs - STUCK_GRACE_MS));
    if (stuck.length) this.logger.warn(`Failed ${stuck.length} evidence export(s) stuck in Processing`);

    await this.requeueStale(now);
    await this.removeStaleParts(storage.evidenceDir(), now);
    return expired;
  }

  async requeueStale(now: Date = new Date()): Promise<number> {
    if (!this.queue) return 0;
    let rows: { id: bigint }[];
    try {
      rows = await this.db
        .select({ id: EvidenceExports.Id })
        .from(EvidenceExports)
        .where(
          and(
            eq(EvidenceExports.Status, EVIDENCE_EXPORT_STATUS.QUEUED),
            lt(EvidenceExports.CreatedAt, new Date(now.getTime() - REQUEUE_AFTER_MS)),
          ),
        )
        .orderBy(EvidenceExports.Id);
    } catch (error) {
      this.logger.warn(`Could not list stale queued evidence exports: ${error instanceof Error ? error.name : 'error'}`);
      return 0;
    }
    let added = 0;
    for (const { id } of rows) {
      try {
        await this.queue.add('export', { exportId: String(id) }, { jobId: `evidence-export-${id}` });
        added += 1;
      } catch (error) {
        this.logger.warn(`Could not re-enqueue evidence export ${id}: ${error instanceof Error ? error.name : 'error'}`);
      }
    }
    return added;
  }

  private async removeStaleParts(dir: string, now: Date): Promise<void> {
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return;
    }
    for (const name of names) {
      if (!name.endsWith('.part')) continue;
      const path = join(dir, name);
      try {
        const info = await stat(path);
        if (info.isFile() && now.getTime() - info.mtimeMs > STALE_PART_MS) await rm(path, { force: true });
      } catch {
        continue;
      }
    }
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.running = this.purgeExpired()
        .catch((error: unknown) =>
          this.logger.warn(`Evidence cleanup failed (will retry): ${error instanceof Error ? error.name : 'error'}`),
        )
        .finally(() => {
          this.running = null;
          this.schedule(EVIDENCE_CLEANUP_INTERVAL_MS);
        });
    }, delayMs);
    this.timer.unref();
  }

  private async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.running?.catch(() => undefined);
  }
}
