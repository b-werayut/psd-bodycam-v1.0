import { and, eq, sql } from 'drizzle-orm';
import type { DrizzleExecutor } from '../../db/db.types';
import type { RoleId, UserId } from '../../db/ids';
import { Permissions, RolePermissions, Roles, Users } from '../../db/schema';
import { USER_STATUS } from '../../modules/auth/lockout';
import { effectivePermissions, type PermissionCode, type RoleCode } from './permission-catalog';

export type AccountAccess = {
  username: string;
  roleId: RoleId;
  roleCode: RoleCode;
  permissions: PermissionCode[];
  ssoEnabled: boolean;
  ssoVersion: number;
};

const grantedCodes = sql<string[]>`array(
  select ${Permissions.Code} from ${RolePermissions}
  inner join ${Permissions} on ${Permissions.Id} = ${RolePermissions.PermissionId}
  where ${RolePermissions.RoleId} = ${Users.RoleId})`;

export async function activeAccountAccess(executor: DrizzleExecutor, userId: UserId): Promise<AccountAccess | null> {
  const [account] = await executor
    .select({
      username: Users.Username,
      roleId: Users.RoleId,
      roleCode: Roles.Code,
      ssoEnabled: Users.SsoEnabled,
      ssoVersion: Users.SsoVersion,
      grantedCodes,
    })
    .from(Users)
    .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
    .where(and(eq(Users.Id, userId), eq(Users.Status, USER_STATUS.ACTIVE), eq(Users.IsDeleted, false)))
    .limit(1);
  if (!account) return null;
  const { grantedCodes: granted, ...access } = account;
  return { ...access, permissions: effectivePermissions(account.roleCode, granted) };
}
