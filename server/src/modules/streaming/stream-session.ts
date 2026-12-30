import { Logger } from '@nestjs/common';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { errorMessage } from '../../common/errors/describe-error';
import type { DrizzleExecutor } from '../../db/db.types';
import type { UserId } from '../../db/ids';
import { StreamingSessions } from '../../db/schema';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import { userRoom } from '../realtime/realtime-rooms';

export type StreamSessionRow = typeof StreamingSessions.$inferSelect;

export const STREAM_STATUS = { REQUESTED: 1, ACTIVE: 2, ENDED: 3, FAILED: 4 } as const;
export const OPEN_STREAM_STATUSES = [STREAM_STATUS.REQUESTED, STREAM_STATUS.ACTIVE];
export const STREAM_END_REASON = { USER: 1, IDLE: 2, FAILED: 3, POLICY: 4, SESSION_CUT: 5 } as const;

export const secondsWatched = sql<number>`greatest(0, extract(epoch from (now() - coalesce(${StreamingSessions.StartedAt}, ${StreamingSessions.RequestedAt})))::int)`;

const logger = new Logger('StreamSession');

export function emitStreamStatus(realtime: Pick<RealtimeGateway, 'bus'>, row: StreamSessionRow): void {
  try {
    realtime.bus?.to(userRoom(row.UserId)).emit('stream:status', {
      sessionToken: row.SessionToken,
      deviceId: String(row.DeviceId),
      status: row.Status,
      endReason: row.EndReason,
    });
  } catch (error) {
    logger.warn(`failed to push stream status via realtime: ${errorMessage(error)}`);
  }
}

export function endWebStreams(executor: DrizzleExecutor, userId: UserId): Promise<StreamSessionRow[]> {
  return executor
    .update(StreamingSessions)
    .set({
      Status: STREAM_STATUS.ENDED,
      EndReason: STREAM_END_REASON.SESSION_CUT,
      EndedAt: new Date(),
      DurationSeconds: secondsWatched,
    })
    .where(
      and(
        eq(StreamingSessions.UserId, userId),
        isNull(StreamingSessions.UserDeviceId),
        inArray(StreamingSessions.Status, OPEN_STREAM_STATUSES),
      ),
    )
    .returning();
}
