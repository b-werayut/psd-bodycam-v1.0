import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { RedisLockService } from '../../common/lock/redis-lock.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { ensureMonthlyPartitions, type PartitionEnsureResult } from '../../db/partition-ensure';
import { errorMessage } from '../../common/errors/describe-error';

const LOCK_KEY = 'partition:maintenance';
const LOCK_TTL_SECONDS = 300;
export const PARTITION_MAINTENANCE_INTERVAL_MS = 24 * 3_600_000;

@Injectable()
export class PartitionMaintenanceJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(PartitionMaintenanceJob.name);
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly lock: RedisLockService,
  ) {}

  onApplicationBootstrap(): void {
    void this.loop();
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  runOnce(now: Date = new Date()): Promise<PartitionEnsureResult | null> {
    return this.lock.withLock(LOCK_KEY, LOCK_TTL_SECONDS, () => this.ensure(now));
  }

  private async ensure(now: Date): Promise<PartitionEnsureResult> {
    const result = await ensureMonthlyPartitions(this.db, now, this.logger);
    if (result.created.length > 0) this.logger.log(`Created partitions ahead: ${result.created.join(', ')}`);
    return result;
  }

  private async loop(): Promise<void> {
    try {
      await this.runOnce();
    } catch (error) {
      this.logger.error(`PartitionMaintenance failed: ${errorMessage(error)}`);
    }
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.loop(), PARTITION_MAINTENANCE_INTERVAL_MS);
    this.timer.unref();
  }
}
