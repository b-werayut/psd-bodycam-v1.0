import { Logger } from '@nestjs/common';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import { USERS_ROOM } from '../realtime/realtime-rooms';
import { errorMessage } from '../../common/errors/describe-error';

export const USERS_CHANGED = 'users:changed';

const logger = new Logger('UserEvents');

export function emitUsersChanged(realtime: RealtimeGateway | null): void {
  try {
    realtime?.bus?.to(USERS_ROOM).emit(USERS_CHANGED, {});
  } catch (error) {
    logger.warn(`Failed to push ${USERS_CHANGED}: ${errorMessage(error)}`);
  }
}
