import { Inject, Logger } from '@nestjs/common';
import { type OnGatewayConnection, type OnGatewayInit, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { DefaultEventsMap, Namespace, Server, Socket } from 'socket.io';
import { verifyAccessToken } from '../../common/auth/access-token';
import { activeAccountAccess } from '../../common/auth/account-access';
import { isTeamScoped, type PermissionHolder, type RoleCode } from '../../common/auth/permission-catalog';
import type { JwtPayload } from '../../common/auth/auth-user';
import { deviceSessionActive } from '../../common/auth/device-session';
import { ssoVersionMatches } from '../../common/auth/sso-session';
import { corsOrigins } from '../../common/config/cors';
import { errorMessage } from '../../common/errors/describe-error';
import { RealtimeEmitterService } from '../../common/realtime-bus/realtime-emitter.service';
import { REALTIME_NAMESPACE, type BroadcastBus, type BroadcastTarget } from '../../common/realtime-bus/realtime-bus.types';
import { isRecord } from '../../common/validation/record';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { activeLeaderTeam } from '../mobile/team-scope.query';
import type { SessionRevocation } from '../users/session-revocation.notifier';
import { deviceRoom, roleRoom, roomsForClient, ssoSessionRoom, teamRoom, userRoom } from './realtime-rooms';
import type { TeamId, UserDeviceId, UserId } from '../../db/ids';
import { tokenIds } from '../../common/auth/token-ids';

export type LeaderMove = { teamId: TeamId; fromUserIds: UserId[]; fromTeamIds: TeamId[]; toUserId: UserId };

type SocketAccess = PermissionHolder & { teamId: string | null };
type SocketData = { user?: JwtPayload; access?: SocketAccess };
type RealtimeSocket = Socket<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, SocketData>;
type RealtimeNamespace = Namespace<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, SocketData>;

export const REALTIME_UNAUTHORIZED = 'unauthorized';

@WebSocketGateway({ namespace: REALTIME_NAMESPACE, cors: { origin: corsOrigins(), credentials: true } })
export class RealtimeGateway implements OnGatewayInit<RealtimeNamespace>, OnGatewayConnection<RealtimeSocket> {
  private readonly logger = new Logger(RealtimeGateway.name);
  private warnedNoBus = false;

  @WebSocketServer()
  server!: Server;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly emitter: RealtimeEmitterService,
  ) {}

  afterInit(namespace: RealtimeNamespace): void {
    namespace.use((socket, next) => {
      this.authenticate(socket).then(
        () => next(),
        () => next(new Error(REALTIME_UNAUTHORIZED)),
      );
    });
  }

  async handleConnection(client: RealtimeSocket): Promise<void> {
    const { user, access } = client.data;
    if (!user || !access) {
      client.disconnect(true);
      return;
    }
    try {
      if (user.ssoVersion !== null) await client.join(ssoSessionRoom(user.sub, user.ssoVersion ?? 0));
      await client.join(roomsForClient({ ...access, sub: user.sub, userDeviceId: user.did ?? null }));
      if (!sameAccess(access, await this.accessOf(user))) client.disconnect(true);
    } catch (error) {
      this.logger.warn(`failed to admit a realtime client of user ${user.sub}: ${errorMessage(error)}`);
      client.disconnect(true);
    }
  }

  moveTeamRoom(move: LeaderMove): void {
    const bus = this.bus;
    if (!bus) return;
    try {
      for (const userId of move.fromUserIds) this.leave(socketsOf(bus, userId), teamRoom(move.teamId));
      const to = socketsOf(bus, move.toUserId);
      if (move.fromTeamIds.length) this.leave(to, move.fromTeamIds.map((id) => teamRoom(id)));
      if (!to.socketsJoin) throw new Error('bus cannot join rooms');
      to.socketsJoin(teamRoom(move.teamId));
    } catch (error) {
      this.logger.warn(`failed to move realtime team room of team ${move.teamId}: ${String(error)}`);
    }
  }

  leaveTeamRooms(userId: UserId, teamIds: readonly TeamId[]): void {
    const bus = this.bus;
    if (!bus) return;
    try {
      this.leave(socketsOf(bus, userId), teamIds.map((id) => teamRoom(id)));
    } catch (error) {
      this.logger.warn(`failed to take user ${userId} out of realtime team rooms: ${String(error)}`);
    }
  }

  private leave(target: BroadcastTarget, rooms: string | string[]): void {
    if (!target.socketsLeave) throw new Error('bus cannot leave rooms');
    target.socketsLeave(rooms);
  }

  revokeUserSessions(userId: UserId, payload: SessionRevocation): void {
    const bus = this.bus;
    if (!bus) return;
    try {
      const version = payload.scope === 'account' ? payload.ssoVersion : undefined;
      const rooms = version === undefined ? [userRoom(userId)]
        : version === 1 ? [ssoSessionRoom(userId, 0), ssoSessionRoom(userId, version)] : [ssoSessionRoom(userId, version)];
      for (const room of rooms) {
        bus.to(room).emit('session:revoked', payload);
        bus.to(room).disconnectSockets?.(true);
      }
    } catch (error) {
      this.logger.warn(`failed to revoke session of user ${userId} via realtime: ${String(error)}`);
    }
  }

  revokeDeviceSessions(userDeviceId: UserDeviceId, payload: SessionRevocation): void {
    const bus = this.bus;
    if (!bus) return;
    try {
      bus.to(deviceRoom(userDeviceId)).emit('session:revoked', payload);
      bus.to(deviceRoom(userDeviceId)).disconnectSockets?.(true);
    } catch (error) {
      this.logger.warn(`failed to revoke sessions of device ${userDeviceId} via realtime: ${String(error)}`);
    }
  }

  dropUserSockets(userId: UserId): void {
    this.dropSockets(userRoom(userId));
  }

  dropRoleSockets(roleCode: RoleCode): void {
    this.dropSockets(roleRoom(roleCode));
  }

  private dropSockets(room: string): void {
    try {
      this.bus?.to(room).disconnectSockets?.(true);
    } catch (error) {
      this.logger.warn(`failed to drop the realtime sockets in ${room}: ${String(error)}`);
    }
  }

  get bus(): BroadcastBus | null {
    if (this.server) return this.server;
    const emitterBus = this.emitter.bus;
    if (emitterBus) return emitterBus;
    if (!this.warnedNoBus) {
      this.warnedNoBus = true;
      this.logger.warn('This process has no Socket.IO server and no Redis emitter, so realtime push is skipped');
    }
    return null;
  }

  private async authenticate(socket: RealtimeSocket): Promise<void> {
    const auth: unknown = socket.handshake.auth;
    const token = isRecord(auth) ? auth.token : undefined;
    if (typeof token !== 'string' || !token) throw new Error('missing token');
    const payload = await verifyAccessToken(token);
    if (!payload) throw new Error('invalid token');
    const access = await this.accessOf(payload);
    if (!access) throw new Error('session not active');
    socket.data.user = payload;
    socket.data.access = access;
  }

  private async accessOf(payload: JwtPayload): Promise<SocketAccess | null> {
    const { userId, userDeviceId } = tokenIds(payload);
    const account = await activeAccountAccess(this.db, userId);
    if (!account || !ssoVersionMatches(account.ssoEnabled, account.ssoVersion, payload.ssoVersion)) return null;
    const { roleCode, permissions } = account;
    if (isTeamScoped(roleCode) !== (userDeviceId !== null)) return null;
    if (userDeviceId === null) return { roleCode, permissions, teamId: null };
    if (!(await deviceSessionActive(this.db, userId, userDeviceId, payload.deviceSessionVersion ?? 0))) return null;
    const team = await activeLeaderTeam(this.db, userId);
    return { roleCode, permissions, teamId: team ? String(team.id) : null };
  }
}

function socketsOf(bus: BroadcastBus, userId: UserId): BroadcastTarget {
  const room = userRoom(userId);
  return bus.in ? bus.in(room) : bus.to(room);
}

function sameAccess(before: SocketAccess, now: SocketAccess | null): boolean {
  return now !== null && now.roleCode === before.roleCode && now.teamId === before.teamId && now.permissions.join() === before.permissions.join();
}
