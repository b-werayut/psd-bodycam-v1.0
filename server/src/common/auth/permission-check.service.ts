import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB, DrizzleExecutor } from '../../db/db.types';
import { Permissions, RolePermissions } from '../../db/schema';
import { effectivePermissions, isSuperAdmin, type PermissionCode, type RoleCode } from './permission-catalog';
import type { RoleId } from '../../db/ids';

@Injectable()
export class PermissionCheckService {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  async roleGrants(roleId: RoleId, roleCode: RoleCode, executor: DrizzleExecutor = this.db): Promise<PermissionCode[]> {
    if (isSuperAdmin(roleCode)) return effectivePermissions(roleCode, []);
    const rows = await executor
      .select({ code: Permissions.Code })
      .from(RolePermissions)
      .innerJoin(Permissions, eq(Permissions.Id, RolePermissions.PermissionId))
      .where(eq(RolePermissions.RoleId, roleId));
    return effectivePermissions(roleCode, rows.map((r) => r.code));
  }
}
