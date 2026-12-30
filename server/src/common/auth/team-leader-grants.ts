import { and, eq } from 'drizzle-orm';
import type { DrizzleExecutor } from '../../db/db.types';
import { Permissions, RolePermissions, Roles } from '../../db/schema';
import type { PermissionCode, RoleCode } from './permission-catalog';

const TEAM_LEADER: RoleCode = 'TEAM_LEADER';

export async function teamLeadersHold(executor: DrizzleExecutor, permission: PermissionCode): Promise<boolean> {
  const grants = await executor
    .select({ roleId: RolePermissions.RoleId })
    .from(RolePermissions)
    .innerJoin(Roles, eq(Roles.Id, RolePermissions.RoleId))
    .innerJoin(Permissions, eq(Permissions.Id, RolePermissions.PermissionId))
    .where(and(eq(Roles.Code, TEAM_LEADER), eq(Permissions.Code, permission)));
  return grants.length > 0;
}
