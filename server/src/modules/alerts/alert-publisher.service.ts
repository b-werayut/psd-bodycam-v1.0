import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { Roles, Users } from '../../db/schema';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { ALERTS_ROOM, userRoom } from '../realtime/realtime-rooms';
import { audienceOf, type AlertAudience } from './alert-types';
import type { UserId } from '../../db/ids';
import { errorMessage } from '../../common/errors/describe-error';

export type AlertNewEvent = {
  alertId: string;
  alertType: number;
  severity: number;
  title: string;
  message: string;
  deviceId: string | null;
  occurredAt: string;
};

export type AlertChangedEvent = { alertId: string; alertType: number; status: 2 | 3 };

export type AlertEventName = 'alert:new' | 'alert:changed';

export function alertRooms(audience: AlertAudience, superAdminIds: readonly (bigint | string)[]): string[] {
  if (audience === 'operator') return [ALERTS_ROOM];
  return superAdminIds.map((id) => userRoom(id));
}

@Injectable()
export class AlertPublisher {
  private readonly logger = new Logger(AlertPublisher.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly realtime: RealtimeGateway,
  ) {}

  async publish(alertType: number, event: AlertEventName, payload: AlertNewEvent | AlertChangedEvent): Promise<void> {
    const bus = this.realtime.bus;
    if (!bus) return;
    try {
      const audience = audienceOf(alertType);
      const superAdmins = audience === 'admin' ? await this.activeSuperAdminIds() : [];
      for (const room of alertRooms(audience, superAdmins)) bus.to(room).emit(event, payload);
    } catch (error) {
      this.logger.warn(`Failed to push ${event}: ${errorMessage(error)}`);
    }
  }

  private async activeSuperAdminIds(): Promise<UserId[]> {
    const rows = await this.db
      .select({ id: Users.Id })
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(and(eq(Roles.Code, 'SUPER_ADMIN'), eq(Users.Status, 1), eq(Users.IsDeleted, false)));
    return rows.map((row) => row.id);
  }
}
