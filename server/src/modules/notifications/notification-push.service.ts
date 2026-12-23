import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, eq, exists, gt, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { PUSH_PROVIDER, type PushMessage, type PushProvider, type PushResult } from '../../common/push/push-provider.interface';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB, DrizzleExecutor } from '../../db/db.types';
import { Notifications, PushTokens, RefreshTokens, UserDevices } from '../../db/schema';
import { NOTIFICATION_TYPE, notificationTypeName, parseNotificationData, PUSH_STATUS } from './notification-types';
import type { NotificationId, PushTokenId, UserId } from '../../db/ids';
import { errorMessage } from '../../common/errors/describe-error';

export const PUSH_MAX_AGE_MS = 24 * 3_600_000;
export const PUSH_MAX_ATTEMPTS = 5;

export type PushOutcome = 'sent' | 'skipped' | 'failed' | 'retry' | 'gone';

type ClaimedNotification = {
  id: NotificationId;
  userId: UserId;
  type: number;
  title: string;
  body: string;
  data: unknown;
  attempts: number;
  createdAt: Date;
};

type Target = { id: PushTokenId; token: string };

@Injectable()
export class NotificationPushService {
  private readonly logger = new Logger(NotificationPushService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    @Inject(PUSH_PROVIDER) private readonly provider: PushProvider,
  ) {}

  deliver(notificationId: NotificationId, now: Date = new Date()): Promise<PushOutcome> {
    return this.db.transaction(async (tx) => {
      const row = await this.claim(tx, notificationId);
      if (!row) return 'gone';
      if (row.createdAt.getTime() < now.getTime() - PUSH_MAX_AGE_MS) {
        await this.finish(tx, row.id, PUSH_STATUS.FAILED);
        return 'failed';
      }

      const targets = await this.targets(tx, row, now);
      if (targets.length === 0) {
        await this.finish(tx, row.id, PUSH_STATUS.SKIPPED);
        return 'skipped';
      }

      const result = await this.send(targets, messageOf(row));
      return this.record(tx, row, targets, result, now);
    });
  }

  private async claim(tx: DrizzleExecutor, id: NotificationId): Promise<ClaimedNotification | undefined> {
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

  private targets(tx: DrizzleExecutor, row: ClaimedNotification, now: Date): Promise<Target[]> {
    return tx
      .select({ id: PushTokens.Id, token: PushTokens.Token })
      .from(PushTokens)
      .innerJoin(UserDevices, eq(UserDevices.Id, PushTokens.UserDeviceId))
      .where(
        and(
          eq(PushTokens.UserId, row.userId),
          eq(PushTokens.IsRevoked, false),
          eq(UserDevices.UserId, row.userId),
          eq(UserDevices.IsRevoked, false),
          this.deviceRule(tx, row, now),
        ),
      )
      .orderBy(asc(PushTokens.Id));
  }

  private deviceRule(tx: DrizzleExecutor, row: ClaimedNotification, now: Date): SQL | undefined {
    if (row.type === NOTIFICATION_TYPE.SECURITY_NOTICE) {
      const { deviceId } = parseNotificationData(row.data);
      return and(isNotNull(UserDevices.BoundAt), deviceId ? ne(UserDevices.Id, BigInt(deviceId)) : undefined);
    }
    const liveSession = tx
      .select({ one: sql`1` })
      .from(RefreshTokens)
      .where(
        and(eq(RefreshTokens.UserDeviceId, UserDevices.Id), isNull(RefreshTokens.RevokedAt), gt(RefreshTokens.ExpiresAt, now)),
      );
    return and(eq(UserDevices.PushEnabled, true), or(isNotNull(UserDevices.BoundAt), exists(liveSession)));
  }

  private async send(targets: Target[], message: PushMessage): Promise<PushResult> {
    try {
      return await this.provider.send(
        targets.map((t) => t.token),
        message,
      );
    } catch (err) {
      this.logger.warn(`Push provider failed for ${targets.length} token(s): ${errorMessage(err)}`);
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

  private async finish(tx: DrizzleExecutor, id: NotificationId, status: number): Promise<void> {
    await tx.update(Notifications).set({ PushStatus: status }).where(eq(Notifications.Id, id));
  }
}

function messageOf(row: ClaimedNotification): PushMessage {
  const data = parseNotificationData(row.data);
  if (row.type === NOTIFICATION_TYPE.SECURITY_NOTICE) {
    return {
      title: row.title,
      body: row.body,
      data: {
        type: notificationTypeName(row.type),
        notificationId: String(row.id),
        event: data.event ?? '',
        deviceId: data.deviceId ?? '',
        link: 'bodycam://security',
      },
    };
  }
  const { workOrderId = '' } = data;
  return {
    title: row.title,
    body: row.body,
    data: {
      type: notificationTypeName(row.type),
      notificationId: String(row.id),
      workOrderId,
      link: `bodycam://jobs/${workOrderId}`,
    },
  };
}
