import { and, eq, isNotNull } from 'drizzle-orm';
import type { DrizzleExecutor } from '../../db/db.types';
import { UserDevices, Users } from '../../db/schema';
import { USER_STATUS } from '../../modules/auth/lockout';

export async function deviceSessionActive(executor: DrizzleExecutor, userId: bigint, userDeviceId: bigint): Promise<boolean> {
  const rows = await executor
    .select({ id: UserDevices.Id })
    .from(UserDevices)
    .innerJoin(Users, eq(Users.Id, UserDevices.UserId))
    .where(
      and(
        eq(UserDevices.Id, userDeviceId),
        eq(UserDevices.UserId, userId),
        eq(UserDevices.IsRevoked, false),
        isNotNull(UserDevices.BoundAt),
        eq(Users.Status, USER_STATUS.ACTIVE),
        eq(Users.IsDeleted, false),
      ),
    )
    .limit(1);
  return rows.length > 0;
}
