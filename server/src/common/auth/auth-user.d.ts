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
  userDeviceId?: bigint | null;
  userDeviceSessionVersion?: number;
};

export type JwtPayload = {
  sub: string;
  username: string;
  roleId: string;
  roleCode: RoleCode;
  permissions: PermissionCode[];
  did?: string;
  deviceSessionVersion?: number;
  ssoVersion?: number | null;
};
