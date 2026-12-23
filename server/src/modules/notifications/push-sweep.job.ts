import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { and, asc, eq, gt, lt } from 'drizzle-orm';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { AuthCodeRequests, Notifications } from '../../db/schema';
import { AUTH_CODE_STATUS } from '../auth/device-binding/auth-code';
import { AuthCodePushService } from './auth-code-push.service';
import { NotificationPushService } from './notification-push.service';
import { PUSH_STATUS } from './notification-types';
import { errorMessage } from '../../common/errors/describe-error';

export const PUSH_SWEEP_INTERVAL_MS = 60_000;
export const PUSH_SWEEP_GRACE_MS = 60_000;
export const PUSH_SWEEP_BATCH = 200;

@Injectable()
export class PushSweepJob implements OnApplicationBootstrap, BeforeApplicationShutdown, OnApplicationShutdown {
  private readonly logger = new Logger(PushSweepJob.name);
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private running: Promise<void> | null = null;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly push: NotificationPushService,
    private readonly codes: AuthCodePushService,
  ) {}

  onApplicationBootstrap(): void {
    this.schedule(PUSH_SWEEP_INTERVAL_MS);
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  async runOnce(now: Date): Promise<number> {
    const rows = await this.db
      .select({ id: Notifications.Id })
      .from(Notifications)
      .where(
        and(
          eq(Notifications.PushStatus, PUSH_STATUS.PENDING),
          lt(Notifications.CreatedAt, new Date(now.getTime() - PUSH_SWEEP_GRACE_MS)),
        ),
      )
      .orderBy(asc(Notifications.Id))
      .limit(PUSH_SWEEP_BATCH);

    for (const { id } of rows) {
      if (this.stopped) break;
      try {
        await this.push.deliver(id, now);
      } catch (err) {
        this.logger.warn(`Push for notification ${id} failed: ${errorMessage(err)}`);
      }
    }
    return rows.length + (await this.sweepCodes(now));
  }

  private async sweepCodes(now: Date): Promise<number> {
    const rows = await this.db
      .select({ id: AuthCodeRequests.Id })
      .from(AuthCodeRequests)
      .where(
        and(
          eq(AuthCodeRequests.PushStatus, PUSH_STATUS.PENDING),
          eq(AuthCodeRequests.Status, AUTH_CODE_STATUS.CODE_SENT),
          gt(AuthCodeRequests.CodeExpiresAt, now),
        ),
      )
      .orderBy(asc(AuthCodeRequests.Id))
      .limit(PUSH_SWEEP_BATCH);

    for (const { id } of rows) {
      if (this.stopped) break;
      try {
        await this.codes.deliver(id, now);
      } catch (err) {
        this.logger.warn(`Push for auth code request ${id} failed: ${errorMessage(err)}`);
      }
    }
    return rows.length;
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.running = this.sweep().finally(() => {
        this.running = null;
        this.schedule(PUSH_SWEEP_INTERVAL_MS);
      });
    }, delayMs);
    this.timer.unref();
  }

  private async sweep(): Promise<void> {
    try {
      await this.runOnce(new Date());
    } catch (err) {
      this.logger.warn(`Push sweep failed, retrying next round: ${errorMessage(err)}`);
    }
  }

  private async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.running?.catch(() => undefined);
  }
}
