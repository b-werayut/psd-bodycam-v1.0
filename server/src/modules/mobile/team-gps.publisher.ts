import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { PermissionCode, RoleCode } from '../../common/auth/permission-catalog';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { Permissions, RolePermissions, Roles, Users } from '../../db/schema';
import { USER_STATUS } from '../auth/lockout';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { userRoom } from '../realtime/realtime-rooms';
import { activeLeaderTeams } from './team-scope.query';
import { TeamScopeService } from './team-scope.service';

const TEAM_LEADER: RoleCode = 'TEAM_LEADER';
const GPS_PERMISSION: PermissionCode = 'tracking:view';

@Injectable()
export class TeamGpsPublisher {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly scope: TeamScopeService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async publish<T extends { deviceId: string }>(points: readonly T[]): Promise<void> {
    const bus = this.realtime.bus;
    if (!bus || !points.length) return;
    const userIds = await this.leadersWithGps();
    if (!userIds.length) return;

    const teams = await activeLeaderTeams(this.db, userIds);
    const scoped = await this.scope.cameraIdsByOwner(
      userIds.map((userId) => ({ userId, teamId: teams.get(userId)?.id ?? null })),
    );
    for (const [userId, cameraIds] of scoped) {
      const visible = new Set(cameraIds.map(String));
      const mine = points.filter((p) => visible.has(p.deviceId));
      if (mine.length) bus.to(userRoom(userId)).emit('gps:batch', { points: mine });
    }
  }

  private async leadersWithGps(): Promise<bigint[]> {
    const rows = await this.db
      .select({ id: Users.Id })
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .innerJoin(RolePermissions, eq(RolePermissions.RoleId, Roles.Id))
      .innerJoin(Permissions, eq(Permissions.Id, RolePermissions.PermissionId))
      .where(
        and(
          eq(Roles.Code, TEAM_LEADER),
          eq(Permissions.Code, GPS_PERMISSION),
          eq(Users.Status, USER_STATUS.ACTIVE),
          eq(Users.IsDeleted, false),
        ),
      );
    return rows.map((r) => r.id);
  }
}
