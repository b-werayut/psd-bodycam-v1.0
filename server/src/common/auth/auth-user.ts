import type { PermissionCode, RoleCode } from './permission-catalog';

export type AuthUserLike = {
  id: bigint;
  username: string;
  roleId: bigint;
  roleCode: string;
};

export type AuthUser = AuthUserLike & {
  roleCode: RoleCode;
  permissions: PermissionCode[];
};

export type JwtPayload = {
  sub: string;
  username: string;
  roleId: string;
  roleCode: RoleCode;
  permissions: PermissionCode[];
};
