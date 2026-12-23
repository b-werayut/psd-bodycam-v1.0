import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { DrizzleTx } from '../../../db/db.types';
import { TeamMembers, Teams } from '../../../db/schema';
import { firstRow } from '../../../common/validation/present';
import type { TeamId, UserId } from '../../../db/ids';

const LEADER = 1;

export async function findTeamIdByRef(tx: DrizzleTx, teamRef: string): Promise<TeamId | null> {
  const [row] = await tx
    .select({ id: Teams.Id })
    .from(Teams)
    .where(and(eq(Teams.BookingTeamRef, teamRef), eq(Teams.IsDeleted, false)));
  return row?.id ?? null;
}

export async function upsertTeamByRef(tx: DrizzleTx, teamRef: string): Promise<TeamId> {
  const existing = await findTeamIdByRef(tx, teamRef);
  if (existing !== null) return existing;

  const [inserted] = await tx
    .insert(Teams)
    .values({ Code: teamRef, Name: teamRef, BookingTeamRef: teamRef })
    .onConflictDoNothing({
      target: Teams.BookingTeamRef,
      where: sql`"BookingTeamRef" is not null and "IsDeleted" = false`,
    })
    .returning({ id: Teams.Id });
  if (inserted) return inserted.id;

  const raced = await findTeamIdByRef(tx, teamRef);
  if (raced === null) throw new Error(`upsertTeamByRef: team ${teamRef} not found after a conflict`);
  return raced;
}

export type LeaderMoveResult = { moved: boolean; fromUserIds: UserId[]; fromTeamIds: TeamId[] };

export async function moveLeader(tx: DrizzleTx, teamId: TeamId, userId: UserId): Promise<LeaderMoveResult> {
  const [team] = await tx.select({ id: Teams.Id }).from(Teams).where(eq(Teams.Id, teamId)).for('no key update');
  if (!team) throw new Error(`moveLeader: team ${teamId} not found`);

  const active = await tx
    .select({ id: TeamMembers.Id, teamId: TeamMembers.TeamId, userId: TeamMembers.UserId, role: TeamMembers.Role })
    .from(TeamMembers)
    .where(
      and(
        isNull(TeamMembers.ValidTo),
        or(and(eq(TeamMembers.TeamId, teamId), eq(TeamMembers.Role, LEADER)), eq(TeamMembers.UserId, userId)),
      ),
    )
    .orderBy(asc(TeamMembers.Id))
    .for('update');
  if (active.some((r) => r.teamId === teamId && r.role === LEADER && r.userId === userId)) {
    return { moved: false, fromUserIds: [], fromTeamIds: [] };
  }

  const clock = firstRow(await tx.execute<{ at: string }>(sql`select clock_timestamp()::text as at`));
  const at = sql`${clock.at}::timestamptz`;

  if (active.length) {
    await tx
      .update(TeamMembers)
      .set({ ValidTo: at })
      .where(inArray(TeamMembers.Id, active.map((r) => r.id)));
  }
  await tx.insert(TeamMembers).values({ TeamId: teamId, UserId: userId, Role: LEADER, ValidFrom: at, AssignedBy: null });
  return {
    moved: true,
    fromUserIds: unique(active.filter((r) => r.teamId === teamId && r.userId !== userId).map((r) => r.userId)),
    fromTeamIds: unique(active.filter((r) => r.userId === userId && r.teamId !== teamId).map((r) => r.teamId)),
  };
}

const unique = <Id>(ids: Id[]): Id[] => [...new Set(ids)];
