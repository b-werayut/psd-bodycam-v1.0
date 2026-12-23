import type { PermissionCode, RoleCode } from './permission-catalog';
import type { RoleId, UserDeviceId, UserId } from '../../db/ids';

export type AuthUserLike = {
  id: UserId;
  username: string;
  roleId: RoleId;
  roleCode: RoleCode;
};

export type AuthUser = AuthUserLike & {
  permissions: PermissionCode[];
  userDeviceId?: UserDeviceId | null;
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
