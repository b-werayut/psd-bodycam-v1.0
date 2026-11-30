export const ORG_ROOM = 'org';

export const TRACKING_ROOM = 'tracking';

export const ALERTS_ROOM = 'alerts';

export const WORK_ORDERS_ROOM = 'work-orders';

export function userRoom(userId: bigint | string): string {
  return `user:${userId}`;
}

export function roomsForClient(identity: { sub: string; roleCode: string; permissions: readonly string[] }): string[] {
  if (identity.roleCode === 'TEAM_LEADER') return [userRoom(identity.sub)];
  const rooms = [ORG_ROOM, userRoom(identity.sub)];
  const admin = identity.roleCode === 'SUPER_ADMIN';
  if (admin || identity.permissions.includes('tracking:view')) rooms.push(TRACKING_ROOM);
  if (admin || identity.permissions.includes('alerts:view')) rooms.push(ALERTS_ROOM);
  if (admin || identity.permissions.includes('work-orders:read')) rooms.push(WORK_ORDERS_ROOM);
  return rooms;
}
