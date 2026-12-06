import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { BookingJobs, Devices, WorkOrders } from '../../db/schema';
import { resolveDeviceRefs } from '../devices/device-refs';
import { scopedCameraIds } from './scope-cameras';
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

const OPEN = 1;
const PLANNED = 6;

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
    const inScope = this.jobCondition(userId, await this.teamOf(userId));
    const jobs = await this.activeJobRefs(inScope);
    const myOpenRefs = jobs.filter((j) => j.status === OPEN).flatMap((j) => j.refs);
    const myPlannedRefs = jobs.filter((j) => j.status === PLANNED).flatMap((j) => j.refs);
    const resolved = await resolveDeviceRefs(this.db, [...myOpenRefs, ...myPlannedRefs]);
    const idsOf = (refs: string[]) => refs.flatMap((ref) => (resolved.has(ref) ? [resolved.get(ref)!.id] : []));
    const myPlanned = idsOf(myPlannedRefs);

    const ids = scopedCameraIds({
      myOpen: idsOf(myOpenRefs),
      myPlanned,
      othersOpen: await this.openElsewhere(inScope, myPlanned),
    });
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

  async canViewDevice({ userId, deviceId }: { userId: bigint; deviceId: bigint }): Promise<boolean> {
    return (await this.cameras(userId)).some((c) => c.id === deviceId);
  }

  private async activeJobRefs(where: SQL): Promise<{ status: number; refs: string[] }[]> {
    const rows = await this.db
      .select({ status: WorkOrders.Status, refs: BookingJobs.DeviceRefs })
      .from(WorkOrders)
      .innerJoin(BookingJobs, eq(BookingJobs.Id, WorkOrders.BookingJobId))
      .where(and(where, inArray(WorkOrders.Status, [OPEN, PLANNED])));
    return rows.map((r) => ({ status: r.status, refs: r.refs ?? [] }));
  }

  private async openElsewhere(inScope: SQL, candidates: bigint[]): Promise<bigint[]> {
    if (!candidates.length) return [];
    const keys = await this.db
      .select({ code: Devices.DeviceCode, vendor: Devices.VendorDeviceId, serial: Devices.SerialNo })
      .from(Devices)
      .where(inArray(Devices.Id, candidates));
    const names = [...new Set(keys.flatMap((k) => [k.code, k.vendor, k.serial]).filter((v): v is string => !!v))].map(
      (v) => v.trim().toLowerCase(),
    );

    const rows = await this.db
      .select({ refs: BookingJobs.DeviceRefs })
      .from(WorkOrders)
      .innerJoin(BookingJobs, eq(BookingJobs.Id, WorkOrders.BookingJobId))
      .where(
        and(
          eq(WorkOrders.Status, OPEN),
          sql`not coalesce(${inScope}, false)`,
          sql`exists (select 1 from unnest(${BookingJobs.DeviceRefs}) as ref where lower(trim(ref)) in ${names})`,
        ),
      );
    const refs = rows.flatMap((r) => r.refs ?? []);
    const resolved = await resolveDeviceRefs(this.db, refs);
    const wanted = new Set(candidates);
    return [...resolved.values()].map((d) => d.id).filter((id) => wanted.has(id));
  }
}
