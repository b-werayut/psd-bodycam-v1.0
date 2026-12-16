import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { and, eq, inArray, or } from 'drizzle-orm';
import { DRIZZLE } from '../../../db/db.constants';
import type { DrizzleDB } from '../../../db/db.types';
import { Permissions, RolePermissions, Roles, Users } from '../../../db/schema';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { userRoom } from '../../realtime/realtime-rooms';
import { USER_STATUS } from '../lockout';

export const USERS_ACTIVATION_REQUESTED = 'users:activation-requested';

@Injectable()
export class ActivationRequestPublisher {
  private readonly logger = new Logger(ActivationRequestPublisher.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    @Optional() private readonly realtime: RealtimeGateway | null,
  ) {}

  async publish(): Promise<void> {
    const bus = this.realtime?.bus;
    if (!bus) return;
    try {
      const managers = this.db
        .select({ roleId: RolePermissions.RoleId })
        .from(RolePermissions)
        .innerJoin(Permissions, eq(Permissions.Id, RolePermissions.PermissionId))
        .where(eq(Permissions.Code, 'users:manage'));
      const rows = await this.db
        .select({ id: Users.Id })
        .from(Users)
        .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
        .where(
          and(
            eq(Users.Status, USER_STATUS.ACTIVE),
            eq(Users.IsDeleted, false),
            or(eq(Roles.Code, 'SUPER_ADMIN'), inArray(Users.RoleId, managers)),
          ),
        );
      for (const { id } of rows) bus.to(userRoom(id)).emit(USERS_ACTIVATION_REQUESTED);
    } catch (err) {
      this.logger.warn(`Failed to push ${USERS_ACTIVATION_REQUESTED}: ${(err as Error).message}`);
    }
  }
}
