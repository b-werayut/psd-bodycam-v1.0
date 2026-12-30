import type { AuthUser } from '../../common/auth/auth-user';
import { isTeamScoped, type RoleCode } from '../../common/auth/permission-catalog';
import { mobileAccessState, type MobileAccessState } from '../auth/device-binding/mobile-access-state';
import { availableUserActions, type UserAction } from './admin-protection';
import { passwordSetupState, visibleRequestedAt, type PasswordSetupState } from './setup-code/setup-code';
import type { AuthCodeRequestId, RoleId, UserId } from '../../db/ids';

export type MobileAccessView = {
  state: MobileAccessState;
  boundDeviceCount: number;
  lastBoundAt: string | null;
  lastSelfResetAt: string | null;
  selfServiceLocked: boolean;
  pendingActivationRequestId: string | null;
};

export type PasswordSetupView = { state: PasswordSetupState; expiresAt: string | null; requestedAt: string | null };

export type UserRowView = {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  roleId: string;
  roleCode: RoleCode;
  roleName: string;
  status: number;
  lastLoginAt: string | null;
  azureLinked: boolean;
  ssoEnabled: boolean;
  bookingEmployeeRef: string | null;
  employeeCode: string | null;
  mobileAccess: MobileAccessView | null;
  passwordSetup: PasswordSetupView;
  hasPassword: boolean;
  availableActions: UserAction[];
};

export type CreatedUserView = UserRowView & { setupCode: string | null; setupCodeExpiresAt: string | null };

export type UserJoinedRow = {
  Id: UserId;
  Username: string;
  FirstName: string;
  LastName: string;
  Email: string | null;
  Phone: string | null;
  RoleId: RoleId;
  RoleCode: RoleCode;
  RoleName: string;
  Status: number;
  LastLoginAt: Date | null;
  AzureObjectId: string | null;
  SsoEnabled: boolean;
  BookingEmployeeRef: string | null;
  EmployeeCode: string | null;
  SetupCodeExpiresAt: Date | null;
  SetupCodeRequestedAt: Date | null;
  HasPassword: boolean;
  BoundDeviceCount: number;
  LastBoundAt: Date | null;
  LastSelfResetAt: Date | null;
  SelfServiceLockedAt: Date | null;
  PendingActivationRequestId: AuthCodeRequestId | null;
};

function mobileAccessOf(row: UserJoinedRow): MobileAccessView | null {
  if (!isTeamScoped(row.RoleCode)) return null;
  return {
    state: mobileAccessState({
      hasPassword: row.HasPassword,
      hasAzure: row.AzureObjectId !== null,
      boundDeviceCount: row.BoundDeviceCount,
    }),
    boundDeviceCount: row.BoundDeviceCount,
    lastBoundAt: row.LastBoundAt?.toISOString() ?? null,
    lastSelfResetAt: row.LastSelfResetAt?.toISOString() ?? null,
    selfServiceLocked: row.SelfServiceLockedAt !== null,
    pendingActivationRequestId: row.PendingActivationRequestId?.toString() ?? null,
  };
}

function passwordSetupOf(row: UserJoinedRow, now: Date): PasswordSetupView {
  const state = passwordSetupState({ hasPassword: row.HasPassword, codeExpiresAt: row.SetupCodeExpiresAt, now });
  const expiresAt = row.SetupCodeExpiresAt?.toISOString() ?? null;
  return {
    state,
    expiresAt: state === 'pending' || state === 'expired' ? expiresAt : null,
    requestedAt: visibleRequestedAt(row.SetupCodeRequestedAt, now)?.toISOString() ?? null,
  };
}

export function toUserRow(row: UserJoinedRow, actor: AuthUser, now = new Date()): UserRowView {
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
    ssoEnabled: row.SsoEnabled,
    bookingEmployeeRef: row.BookingEmployeeRef,
    employeeCode: row.EmployeeCode,
    mobileAccess: mobileAccessOf(row),
    passwordSetup: passwordSetupOf(row, now),
    hasPassword: row.HasPassword,
    availableActions: availableUserActions(actor, {
      id: row.Id,
      status: row.Status,
      roleCode: row.RoleCode,
      selfServiceLocked: row.SelfServiceLockedAt !== null,
    }),
  };
}
