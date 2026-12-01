import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { RedisLockService } from '../../common/lock/redis-lock.service';
import { nextRunAt } from './retention-rules';
import { RetentionService, type RetentionReport } from './retention.service';

const LOCK_KEY = 'retention:daily';
const LOCK_TTL_SECONDS = 1800;
const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;

export type RetentionOptions = { enabled: boolean };

export function retentionOptions(env: Record<string, string | undefined> = process.env): RetentionOptions {
  return { enabled: !/^(false|0|no)$/i.test((env.RETENTION_ENABLED ?? '').trim()) };
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

@Injectable()
export class RetentionJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RetentionJob.name);
  private timer: NodeJS.Timeout | null = null;
  private stopped = true;

  constructor(
    private readonly service: RetentionService,
    private readonly lock: RedisLockService,
  ) {}

  onApplicationBootstrap(): void {
    if (!retentionOptions().enabled) {
      this.logger.log('Retention is disabled (RETENTION_ENABLED=false)');
      return;
    }
    this.start();
  }

  onApplicationShutdown(): void {
    this.stop();
  }

  start(): void {
    this.stopped = false;
    this.schedule();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  tick(): Promise<RetentionReport | null> {
    return this.lock.withLock(LOCK_KEY, LOCK_TTL_SECONDS, () => this.service.apply());
  }

  private schedule(): void {
    if (this.stopped) return;
    const now = new Date();
    const delay = Math.min(MAX_TIMER_DELAY_MS, Math.max(0, nextRunAt(now).getTime() - now.getTime()));
    this.logger.log(`Retention next run in ${Math.round(delay / 60_000)} min`);
    this.timer = setTimeout(() => void this.run(), delay);
    this.timer.unref();
  }

  private async run(): Promise<void> {
    this.timer = null;
    try {
      this.logger.log('Retention run started');
      const report = await this.tick();
      if (report === null) this.logger.log('Retention skipped: lock held elsewhere or Redis unavailable');
      else this.logReport(report);
    } catch (error) {
      this.logger.error(`Retention run failed: ${describeError(error)}`);
    }
    this.schedule();
  }

  private logReport(report: RetentionReport): void {
    let rows = 0;
    let cascaded = 0;
    let partitions = 0;
    let failed = 0;
    for (const result of report.tables) {
      rows += result.rows;
      for (const count of Object.values(result.cascaded ?? {})) cascaded += count;
      partitions += result.partitions.length;
      if (result.error) failed += 1;
    }
    this.logger.log(
      `Retention run finished: rows ${rows}, cascaded ${cascaded}, partitions ${partitions}, tables with errors ${failed}, now ${report.now}`,
    );
  }
}
