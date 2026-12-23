import type { PermissionCode, RoleCode } from '../../common/auth/permission-catalog';
import type { RoleId, UserId } from '../../db/ids';

export type AuthUserView = {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  email: string | null;
  roleCode: RoleCode;
  roleName: string;
  permissions: PermissionCode[];
  hasPassword: boolean;
};

export type UserWithRole = {
  Id: UserId;
  Username: string;
  FirstName: string;
  LastName: string;
  Email: string | null;
  RoleId: RoleId;
  RoleCode: RoleCode;
  RoleName: string;
  HasPassword: boolean;
};

export function toAuthUserView(user: UserWithRole, permissions: PermissionCode[]): AuthUserView {
  return {
    id: user.Id.toString(),
    username: user.Username,
    firstName: user.FirstName,
    lastName: user.LastName,
    email: user.Email,
    roleCode: user.RoleCode,
    roleName: user.RoleName,
    permissions,
    hasPassword: user.HasPassword,
  };
}
