import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB, DrizzleExecutor } from '../../db/db.types';
import { Permissions, RolePermissions } from '../../db/schema';
import {
  PERMISSION_CODES,
  RESERVED_SUPER_ADMIN_PERMISSIONS,
  isPermissionCode,
  isSuperAdmin,
  type PermissionCode,
  type RoleCode,
} from './permission-catalog';
import type { RoleId } from '../../db/ids';

@Injectable()
export class PermissionCheckService {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  async roleGrants(roleId: RoleId, roleCode: RoleCode, executor: DrizzleExecutor = this.db): Promise<PermissionCode[]> {
    if (isSuperAdmin(roleCode)) return [...PERMISSION_CODES];
    const rows = await executor
      .select({ code: Permissions.Code })
      .from(RolePermissions)
      .innerJoin(Permissions, eq(Permissions.Id, RolePermissions.PermissionId))
      .where(eq(RolePermissions.RoleId, roleId));
    const granted = new Set(rows.map((r) => r.code));
    return PERMISSION_CODES.filter(
      (code) => granted.has(code) && isPermissionCode(code) && !RESERVED_SUPER_ADMIN_PERMISSIONS.includes(code),
    );
  }
}
