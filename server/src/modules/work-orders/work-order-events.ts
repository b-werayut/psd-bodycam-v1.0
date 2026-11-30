import { Logger } from '@nestjs/common';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import { TRACKING_ROOM } from '../realtime/realtime-rooms';
import type { WorkOrderChange } from './work-order-writer.service';

export const WORKORDER_CHANGED = 'workorder:changed';

export type WorkOrderChangedEvent = {
  workOrderId: string;
  status: WorkOrderChange['status'];
  needsReview: boolean;
  rowVersion: number;
  change: WorkOrderChange['change'];
};

const logger = new Logger('WorkOrderEvents');

export function emitWorkOrderChanged(realtime: RealtimeGateway, c: WorkOrderChange): void {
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
    bus.to(TRACKING_ROOM).emit(WORKORDER_CHANGED, payload);
    if (c.teamId !== null) bus.to(`team:${c.teamId}`).emit(WORKORDER_CHANGED, payload);
  } catch (err) {
    logger.warn(`Failed to push ${WORKORDER_CHANGED} for work order ${c.workOrderId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
