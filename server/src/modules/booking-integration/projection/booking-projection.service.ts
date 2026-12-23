import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { DrizzleTx } from '../../../db/db.types';
import { BookingJobs, Users } from '../../../db/schema';
import { resolveDeviceRefs } from '../../devices/device-refs';
import type { LeaderMove } from '../../realtime/realtime.gateway';
import type { BookingJobPrevious } from '../../work-orders/work-order-writer.service';
import { isCheckedIn } from '../../work-orders/work-order-rules';
import type { BookingJobSnapshot } from '../mapper/mapper-v1';
import { findTeamIdByRef, moveLeader, upsertTeamByRef } from './booking-teams';
import type { BookingJobId, TeamId, UserId } from '../../../db/ids';

export type ProjectionResult =
  | { kind: 'ignored' }
  | {
      kind: 'applied';
      bookingJobId: BookingJobId;
      teamId: TeamId | null;
      leaderUserId: UserId | null;
      previous: BookingJobPrevious | null;
      leaderMove: LeaderMove | null;
    };

const ISSUE = { UNKNOWN_LEADER_REF: 2, UNMAPPED_STATUS: 3, UNKNOWN_DEVICE_REF: 5 } as const;

const SOURCE_SYSTEM = 'BOOKING';

const NOT_OLDER = sql`case
  when excluded."ExternalUpdatedAt" is not null and "BookingJobs"."ExternalUpdatedAt" is not null
    and excluded."ExternalUpdatedAt" <> "BookingJobs"."ExternalUpdatedAt"
    then excluded."ExternalUpdatedAt" > "BookingJobs"."ExternalUpdatedAt"
  when excluded."ExternalVersion" ~ '^[0-9]+$' and "BookingJobs"."ExternalVersion" ~ '^[0-9]+$'
    then excluded."ExternalVersion"::numeric >= "BookingJobs"."ExternalVersion"::numeric
  else true
end`;

@Injectable()
export class BookingProjectionService {
  async apply(tx: DrizzleTx, s: BookingJobSnapshot): Promise<ProjectionResult> {
    const [existing] = await tx
      .select({
        plannedStartAt: BookingJobs.PlannedStartAt,
        plannedEndAt: BookingJobs.PlannedEndAt,
        deviceRefs: BookingJobs.DeviceRefs,
      })
      .from(BookingJobs)
      .where(and(eq(BookingJobs.SourceSystem, SOURCE_SYSTEM), eq(BookingJobs.ExternalJobId, s.externalJobId)))
      .for('no key update');
    const previous: BookingJobPrevious | null = existing
      ? { plannedStartAt: existing.plannedStartAt, plannedEndAt: existing.plannedEndAt, deviceRefs: existing.deviceRefs ?? [] }
      : null;

    const leaderUserId = s.leaderRef === null ? null : await this.userIdByBookingRef(tx, s.leaderRef);
    const devices = await resolveDeviceRefs(tx, s.deviceRefs);
    const knownTeamId = s.teamRef === null ? null : await findTeamIdByRef(tx, s.teamRef);

    const issues: number[] = [];
    if (s.leaderRef !== null && leaderUserId === null) issues.push(ISSUE.UNKNOWN_LEADER_REF);
    if (s.status === 9) issues.push(ISSUE.UNMAPPED_STATUS);
    if (s.deviceRefs.some((ref) => !devices.has(ref))) issues.push(ISSUE.UNKNOWN_DEVICE_REF);

    const values = {
      ExternalJobNo: s.externalJobNo,
      DoNo: s.doNo,
      ShNo: s.shNo,
      ExternalVersion: s.externalVersion,
      ExternalUpdatedAt: s.externalUpdatedAt,
      Status: s.status,
      RawStatus: s.rawStatus,
      Title: s.title,
      BookingTeamRef: s.teamRef,
      TeamId: knownTeamId,
      BookingLeaderRef: s.leaderRef,
      LeaderUserId: leaderUserId,
      ScheduledDate: s.scheduledDate,
      PlannedStartAt: s.plannedStartAt,
      PlannedEndAt: s.plannedEndAt,
      BookingCheckInAt: s.checkInAt,
      BookingCheckOutAt: s.checkOutAt,
      DeviceRefs: s.deviceRefs,
      SiteName: s.siteName,
      SiteAddress: s.siteAddress,
      SiteLat: s.siteLat,
      SiteLng: s.siteLng,
      Raw: s.raw,
      PayloadHash: s.payloadHash,
      MappingIssues: issues.length ? issues : null,
    };

    const [row] = await tx
      .insert(BookingJobs)
      .values({ SourceSystem: SOURCE_SYSTEM, ExternalJobId: s.externalJobId, ...values })
      .onConflictDoUpdate({
        target: [BookingJobs.SourceSystem, BookingJobs.ExternalJobId],
        set: { ...values, LastSyncedAt: sql`now()`, SourceMissingSince: null },
        setWhere: NOT_OLDER,
      })
      .returning({ id: BookingJobs.Id });
    if (!row) return { kind: 'ignored' };

    let teamId = knownTeamId;
    if (s.teamRef !== null && teamId === null) {
      teamId = await upsertTeamByRef(tx, s.teamRef);
      await tx.update(BookingJobs).set({ TeamId: teamId }).where(eq(BookingJobs.Id, row.id));
    }

    const workedOn = isCheckedIn(s) && s.status !== 4 && s.status !== 5;
    let leaderMove: LeaderMove | null = null;
    if (workedOn && teamId !== null && leaderUserId !== null) {
      const result = await moveLeader(tx, teamId, leaderUserId);
      if (result.moved) {
        leaderMove = { teamId, fromUserIds: result.fromUserIds, fromTeamIds: result.fromTeamIds, toUserId: leaderUserId };
      }
    }

    return { kind: 'applied', bookingJobId: row.id, teamId, leaderUserId, previous, leaderMove };
  }

  private async userIdByBookingRef(tx: DrizzleTx, ref: string): Promise<UserId | null> {
    const [user] = await tx
      .select({ id: Users.Id })
      .from(Users)
      .where(and(eq(Users.BookingEmployeeRef, ref), eq(Users.IsDeleted, false)));
    return user?.id ?? null;
  }
}
