import { and, eq, inArray, or } from 'drizzle-orm';
import type { DrizzleDB } from '../../db/db.types';
import { Permissions, RolePermissions, Roles, Users } from '../../db/schema';
import { USER_STATUS } from './lockout';
import type { UserId } from '../../db/ids';

export async function userManagerIds(db: DrizzleDB): Promise<UserId[]> {
  const managers = db
    .select({ roleId: RolePermissions.RoleId })
    .from(RolePermissions)
    .innerJoin(Permissions, eq(Permissions.Id, RolePermissions.PermissionId))
    .where(eq(Permissions.Code, 'users:manage'));
  const rows = await db
    .select({ id: Users.Id })
    .from(Users)
    .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
    .where(
      and(
        eq(Users.Status, USER_STATUS.ACTIVE),
        eq(Users.IsDeleted, false),
        or(eq(Roles.Code, 'SUPER_ADMIN'), inArray(Users.RoleId, managers)),
      ),
    );
  return rows.map((r) => r.id);
}
