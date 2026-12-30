import { Logger } from '@nestjs/common';
import type { Socket } from 'socket.io';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BroadcastBus } from '../../common/realtime-bus/realtime-bus.types';
import { RealtimeEmitterService } from '../../common/realtime-bus/realtime-emitter.service';
import type { DrizzleDB } from '../../db/db.types';
import { REALTIME_UNAUTHORIZED, RealtimeGateway } from './realtime.gateway';

const operatorAccount = {
  username: 'operator', roleId: 3n, roleCode: 'OPERATOR', grantedCodes: ['tracking:view'], ssoEnabled: true, ssoVersion: 1,
};
const operatorAccess = { roleCode: 'OPERATOR', permissions: ['tracking:view'], teamId: null };

function joiningAfter(account: () => Promise<unknown[]>, user: object = {}) {
  const db = { select: () => ({ from: () => ({ innerJoin: () => ({ where: () => ({ limit: account }) }) }) }) };
  const socket = {
    data: { user: { sub: '31', roleCode: 'OPERATOR', ssoVersion: null, ...user }, access: operatorAccess },
    join: vi.fn(),
    disconnect: vi.fn(),
  };
  const gateway = new RealtimeGateway(db as unknown as DrizzleDB, new RealtimeEmitterService());
  return { socket, connected: () => gateway.handleConnection(socket as unknown as Socket) };
}

function setup(bus: BroadcastBus | null = null) {
  const emitter = new RealtimeEmitterService();
  if (bus) vi.spyOn(emitter, 'bus', 'get').mockReturnValue(bus);
  return new RealtimeGateway({} as DrizzleDB, emitter);
}

const revoked = { scope: 'account', reason: 'Account closed' } as const;
const move = { teamId: 3n, fromUserIds: [10n], fromTeamIds: [4n, 5n], toUserId: 11n };

afterEach(() => vi.restoreAllMocks());

describe('RealtimeGateway', () => {
  it('disconnects a socket that reached the connection hook without an authenticated user', async () => {
    const socket = { data: {}, disconnect: vi.fn(), join: vi.fn() };
    await setup().handleConnection(socket as unknown as Socket);

    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('refuses a connection whose access was never resolved', async () => {
    const socket = { data: { user: { sub: '31', ssoVersion: null } }, join: vi.fn(), disconnect: vi.fn() };
    await setup().handleConnection(socket as unknown as Socket);

    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('keeps a connection whose access is still the same after it joined its rooms', async () => {
    const { socket, connected } = joiningAfter(async () => [operatorAccount]);
    await connected();

    expect(socket.join.mock.calls).toEqual([[['org', 'user:31', 'role:OPERATOR', 'tracking']]]);
    expect(socket.disconnect).not.toHaveBeenCalled();
  });

  it.each([
    ['the account was suspended or deleted', []],
    ['a permission was taken away', [{ ...operatorAccount, grantedCodes: [] }]],
    ['the role was changed', [{ ...operatorAccount, roleCode: 'VIEWER' }]],
  ])('disconnects a connection if %s between the handshake and joining its rooms', async (_change, rows) => {
    const { socket, connected } = joiningAfter(async () => rows);
    await connected();

    expect(socket.join).toHaveBeenCalledOnce();
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });

  it.each([undefined, 1])('disconnects a session revoked between authentication and joining rooms (SSO version %s)', async (ssoVersion) => {
    const { socket, connected } = joiningAfter(async () => [{ ...operatorAccount, ssoEnabled: false, ssoVersion: 2 }], { ssoVersion });
    await connected();

    expect(socket.join.mock.calls.flat(2)).toContain(`user:31:sso:${ssoVersion ?? 0}`);
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });

  it('disconnects instead of crashing the process when the second check cannot read the database', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { socket, connected } = joiningAfter(async () => { throw new Error('connection terminated'); });

    await expect(connected()).resolves.toBeUndefined();

    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(warn).toHaveBeenCalledWith('failed to admit a realtime client of user 31: connection terminated');
  });

  it('drops the sockets of one user or of one role without telling them their session ended', () => {
    const emit = vi.fn();
    const disconnectSockets = vi.fn();
    const to = vi.fn().mockReturnValue({ emit, disconnectSockets });
    const gateway = setup({ to });

    gateway.dropUserSockets(31n);
    gateway.dropRoleSockets('OPERATOR');

    expect(to.mock.calls).toEqual([['user:31'], ['role:OPERATOR']]);
    expect(disconnectSockets.mock.calls).toEqual([[true], [true]]);
    expect(emit).not.toHaveBeenCalled();
  });

  it('warns if dropping sockets fails', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const gateway = setup({ to: () => { throw new Error('emitter unavailable'); } });

    gateway.dropRoleSockets('OPERATOR');

    expect(warn).toHaveBeenCalledWith('failed to drop the realtime sockets in role:OPERATOR: Error: emitter unavailable');
  });

  it('takes the sockets of a user out of the rooms of teams they no longer lead', () => {
    const socketsLeave = vi.fn();
    const inRoom = vi.fn().mockReturnValue({ socketsLeave });

    setup({ to: vi.fn(), in: inRoom }).leaveTeamRooms(31n, [4n, 5n]);

    expect(inRoom.mock.calls).toEqual([['user:31']]);
    expect(socketsLeave.mock.calls).toEqual([[['team:4', 'team:5']]]);
  });

  it('warns if the sockets of a former team leader cannot leave the team rooms', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    setup({ to: () => { throw new Error('emitter unavailable'); } }).leaveTeamRooms(31n, [4n]);

    expect(warn).toHaveBeenCalledWith('failed to take user 31 out of realtime team rooms: Error: emitter unavailable');
  });

  it('sends a device-scoped user revocation through the user room', () => {
    const emit = vi.fn();
    const disconnectSockets = vi.fn();
    const to = vi.fn().mockReturnValue({ emit, disconnectSockets });
    const payload = { scope: 'device', userDeviceId: '11', reason: 'Removed' } as const;

    setup({ to }).revokeUserSessions(31n, payload);

    expect(to).toHaveBeenCalledWith('user:31');
    expect(emit).toHaveBeenCalledWith('session:revoked', payload);
    expect(disconnectSockets).toHaveBeenCalledWith(true);
  });

  it.each([null, 'token-as-text'])('refuses a handshake whose auth payload is %j without reading the database', async (auth) => {
    const select = vi.fn();
    const gateway = new RealtimeGateway({ select } as unknown as DrizzleDB, new RealtimeEmitterService());
    let middleware!: (socket: unknown, next: (error?: Error) => void) => void;
    gateway.afterInit({ use: (fn: typeof middleware) => { middleware = fn; } } as unknown as Parameters<RealtimeGateway['afterInit']>[0]);
    const next = vi.fn();

    middleware({ handshake: { auth }, data: {} }, next);

    await vi.waitFor(() => expect(next).toHaveBeenCalledOnce());
    expect(next.mock.calls[0][0]).toMatchObject({ message: REALTIME_UNAUTHORIZED });
    expect(select).not.toHaveBeenCalled();
  });

  it('warns only once if a worker has no way to broadcast', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const gateway = setup();
    gateway.moveTeamRoom(move);
    gateway.leaveTeamRooms(31n, [4n]);
    gateway.revokeUserSessions(31n, revoked);
    gateway.revokeDeviceSessions(11n, { scope: 'device', reason: 'Removed', userDeviceId: '11' });

    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('realtime push is skipped'));
  });

  it.each([
    [false, 'bus cannot leave rooms'], [true, 'bus cannot join rooms'],
  ])('reports unsupported team moves with the fallback emitter (supports leaving: %s)', (canLeave, message) => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const leave = vi.fn();
    const bus: BroadcastBus = {
      to: (room) => ({ to: busToNext, emit: () => undefined, ...(canLeave ? { socketsLeave: (rooms) => leave(room, rooms) } : {}) }),
    };
    function busToNext(room: string) { return bus.to(room); }
    const gateway = setup(bus);
    gateway.moveTeamRoom(move);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining(message));
    if (canLeave) expect(leave.mock.calls).toEqual([['user:10', 'team:3'], ['user:11', ['team:4', 'team:5']]]);
  });

  it('warns if broadcasting either kind of revocation fails', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const bus: BroadcastBus = {
      to: () => ({ to: (room) => bus.to(room), emit: () => { throw new Error('emitter unavailable'); } }),
    };
    const gateway = setup(bus);
    gateway.revokeUserSessions(31n, revoked);
    gateway.revokeDeviceSessions(11n, { scope: 'device', reason: 'Removed', userDeviceId: '11' });

    expect(warn.mock.calls.flat()).toEqual([
      'failed to revoke session of user 31 via realtime: Error: emitter unavailable',
      'failed to revoke sessions of device 11 via realtime: Error: emitter unavailable',
    ]);
  });
});
