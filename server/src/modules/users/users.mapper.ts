import type { AuthUser } from '../../common/auth/auth-user';
import { availableUserActions, type UserAction } from './admin-protection';

export type UserRowView = {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  roleId: string;
  roleCode: string;
  roleName: string;
  status: number;
  lastLoginAt: string | null;
  azureLinked: boolean;
  bookingEmployeeRef: string | null;
  availableActions: UserAction[];
};

export type UserJoinedRow = {
  Id: bigint;
  Username: string;
  FirstName: string;
  LastName: string;
  Email: string | null;
  Phone: string | null;
  RoleId: bigint;
  RoleCode: string;
  RoleName: string;
  Status: number;
  LastLoginAt: Date | null;
  AzureObjectId: string | null;
  BookingEmployeeRef: string | null;
};

export function toUserRow(row: UserJoinedRow, actor: AuthUser): UserRowView {
  return {
    id: row.Id.toString(),
    username: row.Username,
    firstName: row.FirstName,
    lastName: row.LastName,
    email: row.Email,
    phone: row.Phone,
    roleId: row.RoleId.toString(),
    roleCode: row.RoleCode,
    roleName: row.RoleName,
    status: row.Status,
    lastLoginAt: row.LastLoginAt?.toISOString() ?? null,
    azureLinked: row.AzureObjectId !== null,
    bookingEmployeeRef: row.BookingEmployeeRef,
    availableActions: availableUserActions(actor, { id: row.Id, status: row.Status }),
  };
}
