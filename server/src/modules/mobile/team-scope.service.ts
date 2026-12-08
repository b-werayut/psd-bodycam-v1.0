import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, or, type SQL } from 'drizzle-orm';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { BookingJobs, Devices, WorkOrders } from '../../db/schema';
import { resolveDeviceRefs } from '../devices/device-refs';
import { camerasInScope, WORK_ORDER_OPEN, WORK_ORDER_PLANNED, type ScopeJob, type ScopeOwner } from './scope-cameras';
import { activeLeaderTeam, type TeamRef } from './team-scope.query';

export type ScopedCamera = {
  id: bigint;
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

  teamOf(userId: bigint): Promise<TeamRef | null> {
    return activeLeaderTeam(this.db, userId);
  }

  jobCondition(userId: bigint, team: TeamRef | null): SQL {
    const mine = eq(WorkOrders.LeaderUserId, userId);
    return team ? (or(eq(WorkOrders.TeamId, team.id), mine) as SQL) : mine;
  }

  async cameras(userId: bigint): Promise<ScopedCamera[]> {
    const team = await this.teamOf(userId);
    const ids = (await this.cameraIdsByOwner([{ userId, teamId: team?.id ?? null }])).get(userId) ?? [];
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
      .where(and(inArray(Devices.Id, ids), eq(Devices.IsDeleted, false)))
      .orderBy(asc(Devices.DeviceCode));
  }

  async cameraIdsByOwner(owners: readonly ScopeOwner[]): Promise<Map<bigint, bigint[]>> {
    if (!owners.length) return new Map();
    const jobs = await this.activeJobs();
    return new Map(owners.map((owner) => [owner.userId, camerasInScope(owner, jobs)]));
  }

  async canViewDevice({ userId, deviceId }: { userId: bigint; deviceId: bigint }): Promise<boolean> {
    return (await this.cameras(userId)).some((c) => c.id === deviceId);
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
        return device ? [device.id] : [];
      }),
    }));
  }
}
