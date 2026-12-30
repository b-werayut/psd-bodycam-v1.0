import { describe, expect, it } from 'vitest';
import { ALERTS_ROOM, deviceRoom, ORG_ROOM, roleRoom, roomsForClient, teamRoom, TRACKING_ROOM, userRoom } from './realtime-rooms';

describe('realtime rooms', () => {
  it('team leader joins org, user and team rooms', () => {
    expect(roomsForClient({ sub: '7', roleCode: 'TEAM_LEADER', permissions: ['streaming:view-live'], teamId: '3' })).toEqual([
      'org',
      'user:7',
      'team:3',
    ]);
  });

  it('team leader without team has no team room', () => {
    expect(roomsForClient({ sub: '7', roleCode: 'TEAM_LEADER', permissions: [], teamId: null })).toEqual(['org', 'user:7']);
  });

  it('team leader never joins tracking/alerts/work-orders even with grants', () => {
    const rooms = roomsForClient({
      sub: '7',
      roleCode: 'TEAM_LEADER',
      permissions: ['tracking:view', 'alerts:view', 'work-orders:read'],
      teamId: '3',
      userDeviceId: '9',
    });
    expect(rooms).toEqual(['org', 'user:7', 'team:3', 'device:9']);
  });

  it('a team id is ignored for web roles', () => {
    expect(roomsForClient({ sub: '7', roleCode: 'VIEWER', permissions: [], teamId: '3' })).toEqual(['org', 'user:7', 'role:VIEWER']);
  });
  it('a device session joins its device room', () => {
    expect(roomsForClient({ sub: '7', roleCode: 'TEAM_LEADER', permissions: [], userDeviceId: '9' })).toContain('device:9');
  });

  it('a web session has no device room', () => {
    expect(roomsForClient({ sub: '7', roleCode: 'VIEWER', permissions: [], userDeviceId: null }).some((r) => r.startsWith('device:'))).toBe(false);
  });

  it('every client joins org and its own user room', () => {
    expect(roomsForClient({ sub: '7', roleCode: 'VIEWER', permissions: [] })).toEqual(['org', 'user:7', 'role:VIEWER']);
  });

  it('tracking needs tracking:view, alerts needs alerts:view', () => {
    expect(
      roomsForClient({ sub: '7', roleCode: 'OPERATOR', permissions: ['tracking:view', 'alerts:view', 'devices:read'] }),
    ).toEqual(['org', 'user:7', 'role:OPERATOR', 'tracking', 'alerts']);
    expect(roomsForClient({ sub: '7', roleCode: 'OPERATOR', permissions: ['alerts:view'] })).toEqual([
      'org',
      'user:7',
      'role:OPERATOR',
      'alerts',
    ]);
  });

  it('work-order camera notifications require work-order access', () => {
    expect(roomsForClient({ sub: '7', roleCode: 'VIEWER', permissions: ['work-orders:read'] })).toEqual([
      'org',
      'user:7',
      'role:VIEWER',
      'work-orders',
    ]);
  });

  it('SUPER_ADMIN joins every room whatever its permission list says', () => {
    expect(roomsForClient({ sub: '1', roleCode: 'SUPER_ADMIN', permissions: [] })).toEqual([
      'org',
      'user:1',
      'role:SUPER_ADMIN',
      'tracking',
      'alerts',
      'work-orders',
      'users',
    ]);
  });

  it.each(['users:read', 'users:manage'] as const)('user status updates require %s', (permission) => {
    expect(roomsForClient({ sub: '7', roleCode: 'VIEWER', permissions: [permission] })).toContain('users');
    expect(roomsForClient({ sub: '7', roleCode: 'VIEWER', permissions: [] })).not.toContain('users');
    expect(roomsForClient({ sub: '7', roleCode: 'TEAM_LEADER', permissions: [permission] })).not.toContain('users');
  });

  it('room names', () => {
    expect(ORG_ROOM).toBe('org');
    expect(TRACKING_ROOM).toBe('tracking');
    expect(ALERTS_ROOM).toBe('alerts');
    expect(userRoom(42n)).toBe('user:42');
    expect(userRoom('42')).toBe('user:42');
    expect(deviceRoom(9n)).toBe('device:9');
    expect(teamRoom(3n)).toBe('team:3');
    expect(roleRoom('ADMIN')).toBe('role:ADMIN');
  });
});
