import { and, eq, inArray, isNull, lte, sql } from 'drizzle-orm';
import type { DrizzleExecutor } from '../../db/db.types';
import { TeamMembers, Teams } from '../../db/schema';
import type { TeamId, UserId } from '../../db/ids';

export type TeamRef = { id: TeamId; code: string; name: string };

const LEADER = 1;

export async function activeLeaderTeams(db: DrizzleExecutor, userIds: readonly UserId[]): Promise<Map<UserId, TeamRef>> {
  const out = new Map<UserId, TeamRef>();
  if (!userIds.length) return out;
  const rows = await db
    .select({ userId: TeamMembers.UserId, id: Teams.Id, code: Teams.Code, name: Teams.Name })
    .from(TeamMembers)
    .innerJoin(Teams, eq(Teams.Id, TeamMembers.TeamId))
    .where(
      and(
        inArray(TeamMembers.UserId, [...userIds]),
        eq(TeamMembers.Role, LEADER),
        isNull(TeamMembers.ValidTo),
        lte(TeamMembers.ValidFrom, sql`now()`),
        eq(Teams.IsDeleted, false),
      ),
    );
  for (const { userId, ...team } of rows) if (!out.has(userId)) out.set(userId, team);
  return out;
}

export async function activeLeaderTeam(db: DrizzleExecutor, userId: UserId): Promise<TeamRef | null> {
  return (await activeLeaderTeams(db, [userId])).get(userId) ?? null;
}
