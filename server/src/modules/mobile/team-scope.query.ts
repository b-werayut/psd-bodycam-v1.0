import { and, eq, isNull, lte, sql } from 'drizzle-orm';
import type { DrizzleExecutor } from '../../db/db.types';
import { TeamMembers, Teams } from '../../db/schema';

export type TeamRef = { id: bigint; code: string; name: string };

const LEADER = 1;

export async function activeLeaderTeam(db: DrizzleExecutor, userId: bigint): Promise<TeamRef | null> {
  const [row] = await db
    .select({ id: Teams.Id, code: Teams.Code, name: Teams.Name })
    .from(TeamMembers)
    .innerJoin(Teams, eq(Teams.Id, TeamMembers.TeamId))
    .where(
      and(
        eq(TeamMembers.UserId, userId),
        eq(TeamMembers.Role, LEADER),
        isNull(TeamMembers.ValidTo),
        lte(TeamMembers.ValidFrom, sql`now()`),
        eq(Teams.IsDeleted, false),
      ),
    )
    .limit(1);
  return row ?? null;
}
