import { Logger } from '@nestjs/common';
import { teamLeadersHold } from '../../common/auth/team-leader-grants';
import type { DrizzleDB } from '../../db/db.types';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import { teamRoom, TRACKING_ROOM, userRoom } from '../realtime/realtime-rooms';
import type { WorkOrderChange } from './work-order-writer.service';
import { errorMessage } from '../../common/errors/describe-error';

export const WORKORDER_CHANGED = 'workorder:changed';

export type WorkOrderChangedEvent = {
  workOrderId: string;
  status: WorkOrderChange['status'];
  needsReview: boolean;
  rowVersion: number;
  change: WorkOrderChange['change'];
};

const logger = new Logger('WorkOrderEvents');

export async function emitWorkOrderChanged(db: DrizzleDB, realtime: RealtimeGateway, c: WorkOrderChange): Promise<void> {
  try {
    const bus = realtime.bus;
    if (!bus) return;
    const payload: WorkOrderChangedEvent = {
      workOrderId: String(c.workOrderId),
      status: c.status,
      needsReview: c.needsReview,
      rowVersion: c.rowVersion,
      change: c.change,
    };
    let target = bus.to(TRACKING_ROOM);
    if (await teamLeadersHold(db, 'work-orders:read')) {
      if (c.teamId !== null) target = target.to(teamRoom(c.teamId));
      if (c.leaderUserId !== null) target = target.to(userRoom(c.leaderUserId));
    }
    target.emit(WORKORDER_CHANGED, payload);
  } catch (err) {
    logger.warn(`Failed to push ${WORKORDER_CHANGED} for work order ${c.workOrderId}: ${errorMessage(err)}`);
  }
}
