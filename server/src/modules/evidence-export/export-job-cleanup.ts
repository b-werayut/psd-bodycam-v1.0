import {
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { DrizzleDB } from '../../db/db.types';
import { expireExportFiles, removeStaleParts } from './export-job-files';
import { failStuckExports, queuedExportIds, readyExportsExpiredBy, type ExportJobKind } from './export-job-store';
import { requeueExports, type ExportJobData } from './export-job-worker';
import { errorName } from '../../common/errors/describe-error';

export const EXPORT_CLEANUP_INTERVAL_MS = 60_000;
export const STUCK_GRACE_MS = 5 * 60_000;
export const REQUEUE_AFTER_MS = 2 * 60_000;

export abstract class ExportCleanupJob implements OnApplicationBootstrap, BeforeApplicationShutdown, OnApplicationShutdown {
  protected readonly logger = new Logger(this.constructor.name);
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private running: Promise<unknown> | null = null;

  protected constructor(
    private readonly db: DrizzleDB,
    private readonly queue: Queue<ExportJobData> | null,
    private readonly kind: ExportJobKind,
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
    const due = await readyExportsExpiredBy(this.db, this.kind.table, now);
    const expired = await expireExportFiles(this.db, this.kind, due, this.logger);

    const cutoff = new Date(now.getTime() - this.kind.limits().timeoutMs - STUCK_GRACE_MS);
    const stuck = await failStuckExports(this.db, this.kind.table, cutoff);
    if (stuck.length) this.logger.warn(`Failed ${stuck.length} ${this.kind.label}(s) stuck in Processing`);

    await this.requeueStale(now);
    await removeStaleParts(this.kind.fileDir(), now, this.logger);
    return expired;
  }

  async requeueStale(now: Date = new Date()): Promise<number> {
    if (!this.queue) return 0;
    let ids: bigint[];
    try {
      ids = await queuedExportIds(this.db, this.kind.table, new Date(now.getTime() - REQUEUE_AFTER_MS));
    } catch (error) {
      this.logger.warn(`Could not list stale queued ${this.kind.label}s: ${errorName(error)}`);
      return 0;
    }
    return requeueExports(this.queue, ids, this.kind, this.logger);
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.running = this.purgeExpired()
        .catch((error: unknown) =>
          this.logger.warn(`Cleanup of ${this.kind.label}s failed, retrying next round: ${errorName(error)}`),
        )
        .finally(() => {
          this.running = null;
          this.schedule(EXPORT_CLEANUP_INTERVAL_MS);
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
