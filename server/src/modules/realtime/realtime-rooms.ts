import { holdsPermission, isTeamScoped, type PermissionHolder, type RoleCode } from '../../common/auth/permission-catalog';
import type { TeamId, UserDeviceId, UserId } from '../../db/ids';

export const ORG_ROOM = 'org';

export const TRACKING_ROOM = 'tracking';

export const ALERTS_ROOM = 'alerts';

export const WORK_ORDERS_ROOM = 'work-orders';

export const USERS_ROOM = 'users';

export function userRoom(userId: UserId | string): string {
  return `user:${userId}`;
}

export function ssoSessionRoom(userId: UserId | string, version: number): string {
  return `user:${userId}:sso:${version}`;
}

export function roleRoom(roleCode: RoleCode): string {
  return `role:${roleCode}`;
}

export function deviceRoom(userDeviceId: UserDeviceId | string): string {
  return `device:${userDeviceId}`;
}

export function teamRoom(teamId: TeamId | string): string {
  return `team:${teamId}`;
}

export type RoomIdentity = PermissionHolder & {
  sub: string;
  teamId?: string | null;
  userDeviceId?: string | null;
};

export function roomsForClient(identity: RoomIdentity): string[] {
  const device = identity.userDeviceId ? [deviceRoom(identity.userDeviceId)] : [];
  if (isTeamScoped(identity.roleCode)) {
    return [ORG_ROOM, userRoom(identity.sub), ...(identity.teamId ? [teamRoom(identity.teamId)] : []), ...device];
  }
  const rooms = [ORG_ROOM, userRoom(identity.sub), roleRoom(identity.roleCode), ...device];
  if (holdsPermission(identity, 'tracking:view')) rooms.push(TRACKING_ROOM);
  if (holdsPermission(identity, 'alerts:view')) rooms.push(ALERTS_ROOM);
  if (holdsPermission(identity, 'work-orders:read')) rooms.push(WORK_ORDERS_ROOM);
  if (holdsPermission(identity, 'users:read') || holdsPermission(identity, 'users:manage')) rooms.push(USERS_ROOM);
  return rooms;
}
