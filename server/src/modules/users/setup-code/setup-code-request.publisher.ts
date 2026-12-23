import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { DRIZZLE } from '../../../db/db.constants';
import type { DrizzleDB } from '../../../db/db.types';
import { userManagerIds } from '../../auth/user-managers';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { userRoom } from '../../realtime/realtime-rooms';
import { emitUsersChanged } from '../user-events';
import { errorMessage } from '../../../common/errors/describe-error';

export const USERS_SETUP_CODE_REQUESTED = 'users:setup-code-requested';

export type SetupCodeRequestedEvent = { userId: string; username: string; displayName: string };

@Injectable()
export class SetupCodeRequestPublisher {
  private readonly logger = new Logger(SetupCodeRequestPublisher.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    @Optional() @Inject(RealtimeGateway) private readonly realtime: RealtimeGateway | null,
  ) {}

  async publish(event: SetupCodeRequestedEvent): Promise<void> {
    emitUsersChanged(this.realtime);
    const bus = this.realtime?.bus;
    if (!bus) return;
    try {
      for (const id of await userManagerIds(this.db)) bus.to(userRoom(id)).emit(USERS_SETUP_CODE_REQUESTED, event);
    } catch (err) {
      this.logger.warn(`Failed to push ${USERS_SETUP_CODE_REQUESTED}: ${errorMessage(err)}`);
    }
  }
}
