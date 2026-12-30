import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { DrizzleTx } from '../../../db/db.types';
import { BookingJobs, TeamMembers, WorkOrders } from '../../../db/schema';
import type { BookingJobId, TeamId, UserId } from '../../../db/ids';

export async function reassignLeaderRef(tx: DrizzleTx, userId: UserId, ref: string | null): Promise<{ leftTeamIds: TeamId[] }> {
  const jobs = await tx
    .select({ id: BookingJobs.Id, leaderRef: BookingJobs.BookingLeaderRef, leaderUserId: BookingJobs.LeaderUserId })
    .from(BookingJobs)
    .where(or(eq(BookingJobs.LeaderUserId, userId), ref === null ? undefined : eq(BookingJobs.BookingLeaderRef, ref)))
    .orderBy(asc(BookingJobs.Id))
    .for('no key update');

  const link = jobs.filter((j) => ref !== null && j.leaderRef === ref && j.leaderUserId !== userId).map((j) => j.id);
  const unlink = jobs.filter((j) => j.leaderUserId === userId && (ref === null || j.leaderRef !== ref)).map((j) => j.id);

  const leftTeamIds = await endActiveLeadership(tx, userId);

  const changed = [...link, ...unlink];
  if (changed.length === 0) return { leftTeamIds };
  await tx
    .select({ id: WorkOrders.Id })
    .from(WorkOrders)
    .where(inArray(WorkOrders.BookingJobId, changed))
    .orderBy(asc(WorkOrders.Id))
    .for('no key update');

  await setLeader(tx, link, userId);
  await setLeader(tx, unlink, null);
  return { leftTeamIds };
}

async function endActiveLeadership(tx: DrizzleTx, userId: UserId): Promise<TeamId[]> {
  const active = await tx
    .select({ id: TeamMembers.Id, teamId: TeamMembers.TeamId })
    .from(TeamMembers)
    .where(and(eq(TeamMembers.UserId, userId), isNull(TeamMembers.ValidTo)))
    .orderBy(asc(TeamMembers.Id))
    .for('no key update');
  if (active.length === 0) return [];
  await tx
    .update(TeamMembers)
    .set({ ValidTo: sql`clock_timestamp()` })
    .where(inArray(TeamMembers.Id, active.map((r) => r.id)));
  return active.map((r) => r.teamId);
}

async function setLeader(tx: DrizzleTx, jobIds: BookingJobId[], userId: UserId | null): Promise<void> {
  if (jobIds.length === 0) return;
  await tx.update(BookingJobs).set({ LeaderUserId: userId }).where(inArray(BookingJobs.Id, jobIds));
  await tx
    .update(WorkOrders)
    .set({ LeaderUserId: userId, UpdatedAt: sql`now()` })
    .where(inArray(WorkOrders.BookingJobId, jobIds));
}
