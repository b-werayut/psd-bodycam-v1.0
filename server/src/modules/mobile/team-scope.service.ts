import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, or, type SQL } from 'drizzle-orm';
import type { PermissionCode, RoleCode } from '../../common/auth/permission-catalog';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { BookingJobs, Devices, Permissions, RolePermissions, Roles, Users, WorkOrders } from '../../db/schema';
import { USER_STATUS } from '../auth/lockout';
import { resolveDeviceRefs } from '../devices/device-refs';
import { isMissingDevice, notMissingDevice } from '../devices/device-visibility';
import { camerasInScope, WORK_ORDER_OPEN, WORK_ORDER_PLANNED, type ScopeJob, type ScopeOwner } from './scope-cameras';
import { activeLeaderTeam, activeLeaderTeams, type TeamRef } from './team-scope.query';
import { present } from '../../common/validation/present';
import type { DeviceId, UserId } from '../../db/ids';

const TEAM_LEADER: RoleCode = 'TEAM_LEADER';

export type ScopedCamera = {
  id: DeviceId;
  deviceCode: string;
  name: string | null;
  kind: number;
  vendorDeviceId: string;
  streamingEnabled: boolean;
  status: number;
};

@Injectable()
export class TeamScopeService {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  teamOf(userId: UserId): Promise<TeamRef | null> {
    return activeLeaderTeam(this.db, userId);
  }

  jobCondition(userId: UserId, team: TeamRef | null): SQL {
    const mine = eq(WorkOrders.LeaderUserId, userId);
    return team ? present(or(eq(WorkOrders.TeamId, team.id), mine), 'team scope condition') : mine;
  }

  async cameras(userId: UserId): Promise<ScopedCamera[]> {
    const team = await this.teamOf(userId);
    const ids = camerasInScope({ userId, teamId: team?.id ?? null }, await this.activeJobs());
    if (!ids.length) return [];

    return this.db
      .select({
        id: Devices.Id,
        deviceCode: Devices.DeviceCode,
        name: Devices.Name,
        kind: Devices.Kind,
        vendorDeviceId: Devices.VendorDeviceId,
        streamingEnabled: Devices.StreamingEnabled,
        status: Devices.Status,
      })
      .from(Devices)
      .where(and(inArray(Devices.Id, ids), eq(Devices.IsDeleted, false), notMissingDevice()))
      .orderBy(asc(Devices.DeviceCode));
  }

  async cameraIdsByOwner(owners: readonly ScopeOwner[]): Promise<Map<UserId, DeviceId[]>> {
    if (!owners.length) return new Map();
    const jobs = await this.activeJobs();
    return new Map(owners.map((owner) => [owner.userId, camerasInScope(owner, jobs)]));
  }

  async cameraIdsOfLeadersWith(permission: PermissionCode): Promise<Map<UserId, DeviceId[]>> {
    const userIds = await this.activeLeadersWith(permission);
    if (!userIds.length) return new Map();
    const teams = await activeLeaderTeams(this.db, userIds);
    return this.cameraIdsByOwner(userIds.map((userId) => ({ userId, teamId: teams.get(userId)?.id ?? null })));
  }

  async canViewDevice({ userId, deviceId }: { userId: UserId; deviceId: DeviceId }): Promise<boolean> {
    return (await this.cameras(userId)).some((c) => c.id === deviceId);
  }

  private async activeLeadersWith(permission: PermissionCode): Promise<UserId[]> {
    const rows = await this.db
      .select({ id: Users.Id })
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .innerJoin(RolePermissions, eq(RolePermissions.RoleId, Roles.Id))
      .innerJoin(Permissions, eq(Permissions.Id, RolePermissions.PermissionId))
      .where(
        and(
          eq(Roles.Code, TEAM_LEADER),
          eq(Permissions.Code, permission),
          eq(Users.Status, USER_STATUS.ACTIVE),
          eq(Users.IsDeleted, false),
        ),
      );
    return rows.map((r) => r.id);
  }

  private async activeJobs(): Promise<ScopeJob[]> {
    const rows = await this.db
      .select({
        status: WorkOrders.Status,
        teamId: WorkOrders.TeamId,
        leaderUserId: WorkOrders.LeaderUserId,
        refs: BookingJobs.DeviceRefs,
      })
      .from(WorkOrders)
      .innerJoin(BookingJobs, eq(BookingJobs.Id, WorkOrders.BookingJobId))
      .where(inArray(WorkOrders.Status, [WORK_ORDER_OPEN, WORK_ORDER_PLANNED]));
    const resolved = await resolveDeviceRefs(
      this.db,
      rows.flatMap((r) => r.refs ?? []),
    );
    return rows.map((r) => ({
      status: r.status,
      teamId: r.teamId,
      leaderUserId: r.leaderUserId,
      deviceIds: (r.refs ?? []).flatMap((ref) => {
        const device = resolved.get(ref);
        return device && !isMissingDevice(device) ? [device.id] : [];
      }),
    }));
  }
}
