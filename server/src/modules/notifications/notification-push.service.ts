import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, eq, exists, gt, inArray, isNull, sql } from 'drizzle-orm';
import { PUSH_PROVIDER, type PushMessage, type PushProvider, type PushResult } from '../../common/push/push-provider.interface';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB, DrizzleExecutor } from '../../db/db.types';
import { Notifications, PushTokens, RefreshTokens, UserDevices } from '../../db/schema';
import { NOTIFICATION_TYPE_NAME, PUSH_STATUS } from './notification-types';

export const PUSH_MAX_AGE_MS = 24 * 3_600_000;
export const PUSH_MAX_ATTEMPTS = 5;

export type PushOutcome = 'sent' | 'skipped' | 'failed' | 'retry' | 'gone';

type ClaimedNotification = {
  id: bigint;
  userId: bigint;
  type: number;
  title: string;
  body: string;
  data: unknown;
  attempts: number;
  createdAt: Date;
};

type Target = { id: bigint; token: string };

@Injectable()
export class NotificationPushService {
  private readonly logger = new Logger(NotificationPushService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    @Inject(PUSH_PROVIDER) private readonly provider: PushProvider,
  ) {}

  deliver(notificationId: bigint, now: Date = new Date()): Promise<PushOutcome> {
    return this.db.transaction(async (tx) => {
      const row = await this.claim(tx, notificationId);
      if (!row) return 'gone';
      if (row.createdAt.getTime() < now.getTime() - PUSH_MAX_AGE_MS) {
        await this.finish(tx, row.id, PUSH_STATUS.FAILED);
        return 'failed';
      }

      const targets = await this.targets(tx, row.userId, now);
      if (targets.length === 0) {
        await this.finish(tx, row.id, PUSH_STATUS.SKIPPED);
        return 'skipped';
      }

      const result = await this.send(targets, messageOf(row));
      return this.record(tx, row, targets, result, now);
    });
  }

  private async claim(tx: DrizzleExecutor, id: bigint): Promise<ClaimedNotification | undefined> {
    const [row] = await tx
      .select({
        id: Notifications.Id,
        userId: Notifications.UserId,
        type: Notifications.NotificationType,
        title: Notifications.Title,
        body: Notifications.Body,
        data: Notifications.Data,
        attempts: Notifications.PushAttempts,
        createdAt: Notifications.CreatedAt,
      })
      .from(Notifications)
      .where(and(eq(Notifications.Id, id), eq(Notifications.PushStatus, PUSH_STATUS.PENDING)))
      .for('update', { skipLocked: true });
    return row;
  }

  private targets(tx: DrizzleExecutor, userId: bigint, now: Date): Promise<Target[]> {
    const liveSession = tx
      .select({ one: sql`1` })
      .from(RefreshTokens)
      .where(
        and(eq(RefreshTokens.UserDeviceId, UserDevices.Id), isNull(RefreshTokens.RevokedAt), gt(RefreshTokens.ExpiresAt, now)),
      );
    return tx
      .select({ id: PushTokens.Id, token: PushTokens.Token })
      .from(PushTokens)
      .innerJoin(UserDevices, eq(UserDevices.Id, PushTokens.UserDeviceId))
      .where(
        and(
          eq(PushTokens.UserId, userId),
          eq(PushTokens.IsRevoked, false),
          eq(UserDevices.UserId, userId),
          eq(UserDevices.IsRevoked, false),
          eq(UserDevices.PushEnabled, true),
          exists(liveSession),
        ),
      )
      .orderBy(asc(PushTokens.Id));
  }

  private async send(targets: Target[], message: PushMessage): Promise<PushResult> {
    try {
      return await this.provider.send(
        targets.map((t) => t.token),
        message,
      );
    } catch (err) {
      this.logger.warn(`Push provider failed for ${targets.length} token(s): ${(err as Error).message}`);
      return { sent: 0, failed: targets.length, invalidTokens: [] };
    }
  }

  private async record(
    tx: DrizzleExecutor,
    row: ClaimedNotification,
    targets: Target[],
    result: PushResult,
    now: Date,
  ): Promise<PushOutcome> {
    const invalid = new Set(result.invalidTokens);
    const invalidIds = targets.filter((t) => invalid.has(t.token)).map((t) => t.id);
    const remainingIds = targets.filter((t) => !invalid.has(t.token)).map((t) => t.id);
    const attempts = row.attempts + 1;

    if (invalidIds.length > 0) {
      await tx.update(PushTokens).set({ IsRevoked: true }).where(inArray(PushTokens.Id, invalidIds));
    }

    if (result.sent > 0) {
      if (remainingIds.length > 0) {
        await tx.update(PushTokens).set({ LastUsedAt: now, FailureCount: 0 }).where(inArray(PushTokens.Id, remainingIds));
      }
      await tx
        .update(Notifications)
        .set({ PushStatus: PUSH_STATUS.SENT, PushAttempts: attempts, SentAt: now })
        .where(eq(Notifications.Id, row.id));
      return 'sent';
    }

    if (remainingIds.length > 0) {
      await tx
        .update(PushTokens)
        .set({ FailureCount: sql`${PushTokens.FailureCount} + 1` })
        .where(inArray(PushTokens.Id, remainingIds));
    }
    const failed = remainingIds.length === 0 || attempts >= PUSH_MAX_ATTEMPTS;
    await tx
      .update(Notifications)
      .set({ PushStatus: failed ? PUSH_STATUS.FAILED : PUSH_STATUS.PENDING, PushAttempts: attempts })
      .where(eq(Notifications.Id, row.id));
    return failed ? 'failed' : 'retry';
  }

  private async finish(tx: DrizzleExecutor, id: bigint, status: number): Promise<void> {
    await tx.update(Notifications).set({ PushStatus: status }).where(eq(Notifications.Id, id));
  }
}

function messageOf(row: ClaimedNotification): PushMessage {
  const workOrderId = workOrderIdOf(row.data);
  return {
    title: row.title,
    body: row.body,
    data: {
      type: NOTIFICATION_TYPE_NAME[row.type],
      notificationId: String(row.id),
      workOrderId,
      link: `bodycam://jobs/${workOrderId}`,
    },
  };
}

function workOrderIdOf(data: unknown): string {
  const value = (data as { workOrderId?: unknown } | null)?.workOrderId;
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}
