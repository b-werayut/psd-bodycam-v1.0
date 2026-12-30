import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { NOTIFICATION_PUSH, notificationPushJobId, type NotificationPushJob } from '../../../common/queue/queue.constants';
import { NOTIFICATION_PUSH_QUEUE } from '../../../common/queue/queue.module';
import { DRIZZLE } from '../../../db/db.constants';
import type { DrizzleDB, DrizzleTx } from '../../../db/db.types';
import { IntegrationInbox, WorkOrders } from '../../../db/schema';
import {
  NOTIFICATION_NEW,
  type NotificationNewEvent,
  type RecordedNotification,
} from '../../notifications/notification-types';
import { TeamJobNotifier } from '../../notifications/team-job-notifier';
import { RealtimeGateway, type LeaderMove } from '../../realtime/realtime.gateway';
import { userRoom } from '../../realtime/realtime-rooms';
import { emitWorkOrderChanged } from '../../work-orders/work-order-events';
import { woStatusOf, workOrderTitle } from '../../work-orders/work-order-rules';
import { WorkOrderWriter, type WorkOrderChange } from '../../work-orders/work-order-writer.service';
import { validateInboundBody } from '../inbound/inbound-body';
import { BOOKING_SOURCE, safeErrorSummary } from '../inbound/inbound-call-log.service';
import { mapV1 } from '../mapper/mapper-v1';
import { BookingProjectionService } from '../projection/booking-projection.service';
import type { BookingJobId, InboxId } from '../../../db/ids';

export type InboxOutcome = 'processed' | 'ignored' | 'failed' | 'dead' | 'skipped';

const INBOX = { PENDING: 1, PROCESSED: 2, FAILED: 3, IGNORED: 4, DEAD: 5 } as const;

export const INBOX_MAX_ATTEMPTS = 10;

export class InboxPayloadInvalidError extends Error {
  constructor(fields: string[]) {
    super(`Payload failed v1 validation on fields: ${fields.join(', ')}`);
    this.name = 'InboxPayloadInvalidError';
  }
}

type Committed =
  | { kind: 'skipped' }
  | { kind: 'ignored' }
  | {
      kind: 'processed';
      bookingJobId: BookingJobId;
      change: WorkOrderChange | null;
      leaderMove: LeaderMove | null;
      notifications: RecordedNotification[];
    };

@Injectable()
export class BookingInboxProcessor {
  private readonly logger = new Logger(BookingInboxProcessor.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly projection: BookingProjectionService,
    private readonly writer: WorkOrderWriter,
    private readonly realtime: RealtimeGateway,
    private readonly notifier: TeamJobNotifier,
    @Inject(NOTIFICATION_PUSH_QUEUE) private readonly pushQueue: Queue<NotificationPushJob> | null,
  ) {}

  async process(inboxId: InboxId, now: Date = new Date()): Promise<InboxOutcome> {
    let committed: Committed;
    try {
      committed = await this.db.transaction((tx) => this.processLocked(tx, inboxId, now));
    } catch (err) {
      return this.recordFailure(inboxId, err);
    }
    if (committed.kind === 'processed') {
      if (committed.leaderMove) this.realtime.moveTeamRoom(committed.leaderMove);
      await this.emitAfterCommit(committed.bookingJobId, committed.change);
      await this.announce(committed.notifications);
    }
    return committed.kind;
  }

  private async processLocked(tx: DrizzleTx, inboxId: InboxId, now: Date): Promise<Committed> {
    const [row] = await tx
      .select({ payload: IntegrationInbox.Payload })
      .from(IntegrationInbox)
      .where(
        and(
          eq(IntegrationInbox.Id, inboxId),
          eq(IntegrationInbox.Source, BOOKING_SOURCE),
          inArray(IntegrationInbox.Status, [INBOX.PENDING, INBOX.FAILED]),
        ),
      )
      .for('update', { skipLocked: true });
    if (!row) return { kind: 'skipped' };

    const checked = validateInboundBody(row.payload);
    if (!checked.ok) {
      throw new InboxPayloadInvalidError([...new Set(checked.details.map((d) => d.field))]);
    }
    const snapshot = mapV1(checked.value);

    const projected = await this.projection.apply(tx, snapshot);
    if (projected.kind === 'ignored') {
      await this.finish(tx, inboxId, INBOX.IGNORED);
      return { kind: 'ignored' };
    }

    const change = await this.writer.upsertFromBooking(tx, {
      bookingJobId: projected.bookingJobId,
      title: workOrderTitle(snapshot),
      teamId: projected.teamId,
      leaderUserId: projected.leaderUserId,
      job: {
        status: snapshot.status,
        checkInAt: snapshot.checkInAt,
        checkOutAt: snapshot.checkOutAt,
        plannedStartAt: snapshot.plannedStartAt,
        plannedEndAt: snapshot.plannedEndAt,
        deviceRefs: snapshot.deviceRefs,
      },
      previous: projected.previous,
      now,
    });
    const notifications = change ? await this.notifier.record(tx, change) : [];
    await this.finish(tx, inboxId, INBOX.PROCESSED);
    return { kind: 'processed', bookingJobId: projected.bookingJobId, change, leaderMove: projected.leaderMove, notifications };
  }

  private async finish(tx: DrizzleTx, inboxId: InboxId, status: number): Promise<void> {
    await tx
      .update(IntegrationInbox)
      .set({ Status: status, ProcessedAt: sql`now()` })
      .where(eq(IntegrationInbox.Id, inboxId));
  }

  private async recordFailure(inboxId: InboxId, err: unknown): Promise<InboxOutcome> {
    const summary = safeErrorSummary(err);
    let counted: { status: number; attempts: number } | undefined;
    try {
      [counted] = await this.db
        .update(IntegrationInbox)
        .set({
          Attempts: sql`${IntegrationInbox.Attempts} + 1`,
          Status: sql`case when ${IntegrationInbox.Attempts} + 1 >= ${sql.raw(String(INBOX_MAX_ATTEMPTS))}
            then ${sql.raw(String(INBOX.DEAD))} else ${sql.raw(String(INBOX.FAILED))} end`,
          LastError: summary,
        })
        .where(
          and(eq(IntegrationInbox.Id, inboxId), inArray(IntegrationInbox.Status, [INBOX.PENDING, INBOX.FAILED])),
        )
        .returning({ status: IntegrationInbox.Status, attempts: IntegrationInbox.Attempts });
    } catch (writeErr) {
      this.logger.error(
        `Processing inbox ${inboxId} failed with ${summary}, and the result could not be saved: ${safeErrorSummary(writeErr)}`,
      );
      throw err;
    }

    if (!counted) return 'skipped';
    if (counted.status === INBOX.DEAD) {
      this.logger.error(`inbox ${inboxId} is Dead after ${counted.attempts} failed attempts: ${summary}`);
      return 'dead';
    }
    this.logger.warn(`Processing inbox ${inboxId} failed (attempt ${counted.attempts}): ${summary}`);
    return 'failed';
  }

  private async emitAfterCommit(bookingJobId: BookingJobId, change: WorkOrderChange | null): Promise<void> {
    try {
      const pushed = change ?? (await this.currentAsUpdated(bookingJobId));
      if (pushed) await emitWorkOrderChanged(this.db, this.realtime, pushed);
    } catch (err) {
      this.logger.warn(`Failed to push workorder:changed for BookingJobs ${bookingJobId}: ${safeErrorSummary(err)}`);
    }
  }

  private async announce(notifications: RecordedNotification[]): Promise<void> {
    for (const n of notifications) {
      const notificationId = String(n.id);
      try {
        await this.pushQueue?.add(NOTIFICATION_PUSH, { notificationId }, { jobId: notificationPushJobId(n.id) });
      } catch (err) {
        this.logger.warn(`Failed to queue push for notification ${notificationId}, the sweep will send it: ${safeErrorSummary(err)}`);
      }
      try {
        const event: NotificationNewEvent = {
          notificationId,
          type: 'team-job-created',
          workOrderId: String(n.workOrderId),
        };
        this.realtime.bus?.to(userRoom(n.userId)).emit(NOTIFICATION_NEW, event);
      } catch (err) {
        this.logger.warn(`Failed to push ${NOTIFICATION_NEW} for notification ${notificationId}: ${safeErrorSummary(err)}`);
      }
    }
  }

  private async currentAsUpdated(bookingJobId: BookingJobId): Promise<WorkOrderChange | null> {
    const [wo] = await this.db
      .select({
        id: WorkOrders.Id,
        status: WorkOrders.Status,
        needsReview: WorkOrders.NeedsReview,
        rowVersion: WorkOrders.RowVersion,
        teamId: WorkOrders.TeamId,
        leaderUserId: WorkOrders.LeaderUserId,
      })
      .from(WorkOrders)
      .where(eq(WorkOrders.BookingJobId, bookingJobId));
    if (!wo) return null;
    return {
      workOrderId: wo.id,
      status: woStatusOf(wo.status),
      needsReview: wo.needsReview,
      rowVersion: wo.rowVersion,
      teamId: wo.teamId,
      leaderUserId: wo.leaderUserId,
      change: 'updated',
    };
  }
}
