export const ORG_ROOM = 'org';

export const TRACKING_ROOM = 'tracking';

export const ALERTS_ROOM = 'alerts';

export const WORK_ORDERS_ROOM = 'work-orders';

export const USERS_ROOM = 'users';

export function userRoom(userId: bigint | string): string {
  return `user:${userId}`;
}

export function ssoSessionRoom(userId: bigint | string, version: number): string {
  return `user:${userId}:sso:${version}`;
}

export function deviceRoom(userDeviceId: bigint | string): string {
  return `device:${userDeviceId}`;
}

export function teamRoom(teamId: bigint | string): string {
  return `team:${teamId}`;
}

export type RoomIdentity = {
  sub: string;
  roleCode: string;
  permissions: readonly string[];
  teamId?: string | null;
  userDeviceId?: string | null;
};

export function roomsForClient(identity: RoomIdentity): string[] {
  const device = identity.userDeviceId ? [deviceRoom(identity.userDeviceId)] : [];
  if (identity.roleCode === 'TEAM_LEADER') {
    return [ORG_ROOM, userRoom(identity.sub), ...(identity.teamId ? [teamRoom(identity.teamId)] : []), ...device];
  }
  const rooms = [ORG_ROOM, userRoom(identity.sub), ...device];
  const admin = identity.roleCode === 'SUPER_ADMIN';
  if (admin || identity.permissions.includes('tracking:view')) rooms.push(TRACKING_ROOM);
  if (admin || identity.permissions.includes('alerts:view')) rooms.push(ALERTS_ROOM);
  if (admin || identity.permissions.includes('work-orders:read')) rooms.push(WORK_ORDERS_ROOM);
  if (admin || identity.permissions.includes('users:read') || identity.permissions.includes('users:manage')) rooms.push(USERS_ROOM);
  return rooms;
}
