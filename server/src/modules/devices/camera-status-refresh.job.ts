import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { RedisLockService } from '../../common/lock/redis-lock.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { Devices } from '../../db/schema';
import { TeamCameraStatusPublisher } from '../mobile/team-camera-status.publisher';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { TRACKING_ROOM, WORK_ORDERS_ROOM } from '../realtime/realtime-rooms';
import { DeviceStatusDisplayService, type DisplayStatus } from './device-status-display.service';

const INTERVAL_MS = 15_000;
const LOCK_KEY = 'work-order:camera-status';
const LOCK_TTL_SECONDS = 120;

@Injectable()
export class CameraStatusRefreshJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(CameraStatusRefreshJob.name);
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;
  private lastStatuses = new Map<string, DisplayStatus>();

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly display: DeviceStatusDisplayService,
    private readonly lock: RedisLockService,
    private readonly realtime: RealtimeGateway,
    private readonly teamStatus: TeamCameraStatusPublisher,
  ) {}

  onApplicationBootstrap(): void {
    void this.loop();
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  async runOnce(): Promise<void> {
    await this.lock.withLock(LOCK_KEY, LOCK_TTL_SECONDS, async () => {
      const bus = this.realtime.bus;
      if (!bus) return;
      const devices = await this.db
        .select({ id: Devices.Id, vendorDeviceId: Devices.VendorDeviceId })
        .from(Devices)
        .where(eq(Devices.IsDeleted, false));
      const statuses = await this.display.statuses(devices);
      if (this.stopped) return;
      const changedIds = [...statuses]
        .filter(([id, status]) => {
          const previous = this.lastStatuses.get(id);
          return previous?.platformState !== status.platformState
            || (previous.platformStatusFetchedAt === null) !== (status.platformStatusFetchedAt === null);
        })
        .map(([id]) => id);
      if (statuses.size !== this.lastStatuses.size || changedIds.length > 0) {
        bus.to(WORK_ORDERS_ROOM).emit('workorder:camera-status-changed');
        bus.to(TRACKING_ROOM).emit('tracking:camera-status-changed');
      }
      this.lastStatuses = statuses;
      await this.teamStatus.publish(changedIds).catch((error: unknown) => {
        this.logger.warn(`Could not notify team leaders of camera status changes: ${error instanceof Error ? error.message : String(error)}`);
      });
    });
  }

  private async loop(): Promise<void> {
    try {
      await this.runOnce();
    } catch (error) {
      this.logger.warn(`Could not refresh camera statuses: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.loop(), INTERVAL_MS);
    this.timer.unref();
  }
}
