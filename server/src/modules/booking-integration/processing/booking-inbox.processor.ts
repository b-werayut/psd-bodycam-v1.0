import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { DRIZZLE } from '../../../db/db.constants';
import type { DrizzleDB, DrizzleTx } from '../../../db/db.types';
import { IntegrationInbox, WorkOrders } from '../../../db/schema';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { emitWorkOrderChanged } from '../../work-orders/work-order-events';
import { workOrderTitle, type WoStatus } from '../../work-orders/work-order-rules';
import { WorkOrderWriter, type WorkOrderChange } from '../../work-orders/work-order-writer.service';
import { validateInboundBody } from '../inbound/inbound-body';
import { BOOKING_SOURCE, safeErrorSummary } from '../inbound/inbound-call-log.service';
import { mapV1 } from '../mapper/mapper-v1';
import { BookingProjectionService } from '../projection/booking-projection.service';

export type InboxOutcome = 'processed' | 'ignored' | 'failed' | 'dead' | 'skipped';

const INBOX = { PENDING: 1, PROCESSED: 2, FAILED: 3, IGNORED: 4, DEAD: 5 } as const;

export const INBOX_MAX_ATTEMPTS = 10;

export class InboxPayloadInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InboxPayloadInvalidError';
  }
}

type Committed =
  | { kind: 'skipped' }
  | { kind: 'ignored' }
  | { kind: 'processed'; bookingJobId: bigint; change: WorkOrderChange | null };

@Injectable()
export class BookingInboxProcessor {
  private readonly logger = new Logger(BookingInboxProcessor.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly projection: BookingProjectionService,
    private readonly writer: WorkOrderWriter,
    private readonly realtime: RealtimeGateway,
  ) {}

  async process(inboxId: bigint, now: Date = new Date()): Promise<InboxOutcome> {
    let committed: Committed;
    try {
      committed = await this.db.transaction((tx) => this.processLocked(tx, inboxId, now));
    } catch (err) {
      return this.recordFailure(inboxId, err);
    }
    if (committed.kind === 'processed') await this.emitAfterCommit(committed.bookingJobId, committed.change);
    return committed.kind;
  }

  private async processLocked(tx: DrizzleTx, inboxId: bigint, now: Date): Promise<Committed> {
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
      throw new InboxPayloadInvalidError(checked.details.map((d) => `${d.field}: ${d.issue}`).join('; '));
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
    await this.finish(tx, inboxId, INBOX.PROCESSED);
    return { kind: 'processed', bookingJobId: projected.bookingJobId, change };
  }

  private async finish(tx: DrizzleTx, inboxId: bigint, status: number): Promise<void> {
    await tx
      .update(IntegrationInbox)
      .set({ Status: status, ProcessedAt: sql`now()` })
      .where(eq(IntegrationInbox.Id, inboxId));
  }

  private async recordFailure(inboxId: bigint, err: unknown): Promise<InboxOutcome> {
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
        `Processing inbox ${inboxId} failed (${summary}) and the result could not be saved: ${safeErrorSummary(writeErr)}`,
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

  private async emitAfterCommit(bookingJobId: bigint, change: WorkOrderChange | null): Promise<void> {
    try {
      const pushed = change ?? (await this.currentAsUpdated(bookingJobId));
      if (pushed) emitWorkOrderChanged(this.realtime, pushed);
    } catch (err) {
      this.logger.warn(`Failed to push workorder:changed for BookingJobs ${bookingJobId}: ${safeErrorSummary(err)}`);
    }
  }

  private async currentAsUpdated(bookingJobId: bigint): Promise<WorkOrderChange | null> {
    const [wo] = await this.db
      .select({
        id: WorkOrders.Id,
        status: WorkOrders.Status,
        needsReview: WorkOrders.NeedsReview,
        rowVersion: WorkOrders.RowVersion,
        teamId: WorkOrders.TeamId,
      })
      .from(WorkOrders)
      .where(eq(WorkOrders.BookingJobId, bookingJobId));
    if (!wo) return null;
    return {
      workOrderId: wo.id,
      status: wo.status as WoStatus,
      needsReview: wo.needsReview,
      rowVersion: wo.rowVersion,
      teamId: wo.teamId,
      change: 'updated',
    };
  }
}
