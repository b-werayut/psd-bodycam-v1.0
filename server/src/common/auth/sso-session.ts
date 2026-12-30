import { and, eq } from 'drizzle-orm';
import type { DrizzleExecutor } from '../../db/db.types';
import { Users } from '../../db/schema';
import type { UserId } from '../../db/ids';

export function ssoVersionMatches(enabled: boolean, current: number, version: number | null | undefined): boolean {
  return version === null || (enabled && ((version === undefined || version === 0) ? current === 1 : version === current));
}

export async function ssoSessionActive(
  db: DrizzleExecutor,
  userId: UserId,
  version: number | null | undefined,
): Promise<boolean> {
  if (version === null) return true;
  const [user] = await db.select({ enabled: Users.SsoEnabled, version: Users.SsoVersion })
    .from(Users)
    .where(and(eq(Users.Id, userId), eq(Users.IsDeleted, false)))
    .limit(1)
    .for('share');
  return Boolean(user && ssoVersionMatches(user.enabled, user.version, version));
}
