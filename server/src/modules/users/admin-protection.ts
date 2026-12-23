import {
  RESERVED_SUPER_ADMIN_PERMISSIONS,
  holdsPermission,
  isRoleCode,
  isSuperAdmin,
  isTeamScoped,
  type PermissionCode,
  type PermissionHolder,
  type RoleCode,
} from '../../common/auth/permission-catalog';
import { AppException } from '../../common/errors/app-exception';
import { USER_STATUS } from '../auth/lockout';
import { setupCodeApplies } from './setup-code/setup-code';
import type { UserId } from '../../db/ids';

export function canSeeUser(actorRole: RoleCode, targetRole: RoleCode): boolean {
  return isSuperAdmin(actorRole) || !isSuperAdmin(targetRole);
}

export function requireRoleCode(value: string): RoleCode {
  if (!isRoleCode(value)) throw new AppException(400, 'UNKNOWN_ROLE', `ไม่พบบทบาท '${value}'`);
  return value;
}

export function assertAssignableRole(actorRole: RoleCode, roleCode: RoleCode): void {
  if (!canSeeUser(actorRole, roleCode)) {
    throw new AppException(403, 'SUPER_ADMIN_ACCOUNT_PROTECTED', 'กำหนดบทบาทผู้ดูแลระบบสูงสุดได้เฉพาะผู้ดูแลระบบสูงสุด');
  }
}

export function assertGrantablePermissions(roleCode: RoleCode, codes: readonly PermissionCode[]): void {
  if (isSuperAdmin(roleCode)) return;
  const reserved = codes.filter((c) => RESERVED_SUPER_ADMIN_PERMISSIONS.includes(c));
  if (reserved.length) {
    throw new AppException(400, 'PERMISSION_RESERVED_FOR_SUPER_ADMIN', 'สิทธิ์นี้สงวนไว้สำหรับผู้ดูแลระบบสูงสุด', {
      permissions: reserved,
    });
  }
}

export type UserAction =
  | 'edit'
  | 'suspend'
  | 'restore'
  | 'delete'
  | 'reset-access'
  | 'manage-devices'
  | 'unlock-self-service'
  | 'issue-setup-code';

export function availableUserActions(
  actor: PermissionHolder & { id: UserId },
  target: { id: UserId; status: number; roleCode?: RoleCode; selfServiceLocked?: boolean },
): UserAction[] {
  if (!holdsPermission(actor, 'users:manage')) return [];
  const self = actor.id === target.id;
  const actions: UserAction[] = ['edit'];
  if (target.status === USER_STATUS.ACTIVE && !self) actions.push('suspend');
  if (target.status !== USER_STATUS.ACTIVE) actions.push('restore');
  if (!self) actions.push('delete');
  if (target.roleCode === undefined) return actions;
  if (setupCodeApplies(target.roleCode)) actions.push('issue-setup-code');
  if (isTeamScoped(target.roleCode)) {
    actions.push('reset-access', 'manage-devices');
    if (target.selfServiceLocked) actions.push('unlock-self-service');
  }
  return actions;
}
