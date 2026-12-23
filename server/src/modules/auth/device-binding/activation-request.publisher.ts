import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DRIZZLE } from '../../../db/db.constants';
import type { DrizzleDB } from '../../../db/db.types';
import { AuthCodeRequests, Users } from '../../../db/schema';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { userRoom } from '../../realtime/realtime-rooms';
import { emitUsersChanged } from '../../users/user-events';
import { userManagerIds } from '../user-managers';
import { errorMessage } from '../../../common/errors/describe-error';
import type { AuthCodeRequestId } from '../../../db/ids';

export const USERS_ACTIVATION_REQUESTED = 'users:activation-requested';

export type ActivationRequestKind = 'request' | 'resend';

export type ActivationRequestedEvent = {
  kind: ActivationRequestKind;
  displayName: string;
  employeeCode: string | null;
  deviceName: string | null;
};

@Injectable()
export class ActivationRequestPublisher {
  private readonly logger = new Logger(ActivationRequestPublisher.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    @Optional() @Inject(RealtimeGateway) private readonly realtime: RealtimeGateway | null,
  ) {}

  async publish(requestId: AuthCodeRequestId, kind: ActivationRequestKind): Promise<void> {
    const bus = this.realtime?.bus;
    if (!bus) return;
    try {
      const event = await this.eventOf(requestId, kind);
      if (!event) return;
      emitUsersChanged(this.realtime);
      for (const id of await userManagerIds(this.db)) bus.to(userRoom(id)).emit(USERS_ACTIVATION_REQUESTED, event);
    } catch (err) {
      this.logger.warn(`Failed to push ${USERS_ACTIVATION_REQUESTED}: ${errorMessage(err)}`);
    }
  }

  private async eventOf(requestId: AuthCodeRequestId, kind: ActivationRequestKind): Promise<ActivationRequestedEvent | undefined> {
    const [row] = await this.db
      .select({
        firstName: Users.FirstName,
        lastName: Users.LastName,
        employeeCode: Users.EmployeeCode,
        deviceName: AuthCodeRequests.DeviceName,
      })
      .from(AuthCodeRequests)
      .innerJoin(Users, eq(Users.Id, AuthCodeRequests.UserId))
      .where(eq(AuthCodeRequests.Id, requestId));
    if (!row) return undefined;
    return {
      kind,
      displayName: [row.firstName, row.lastName].filter(Boolean).join(' '),
      employeeCode: row.employeeCode,
      deviceName: row.deviceName,
    };
  }
}
