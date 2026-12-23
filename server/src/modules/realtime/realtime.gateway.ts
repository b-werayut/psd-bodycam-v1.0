import { Inject, Logger } from '@nestjs/common';
import { type OnGatewayConnection, type OnGatewayInit, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { and, eq } from 'drizzle-orm';
import type { DefaultEventsMap, Namespace, Server, Socket } from 'socket.io';
import { verifyAccessToken } from '../../common/auth/access-token';
import { PermissionCheckService } from '../../common/auth/permission-check.service';
import { isTeamScoped, type PermissionHolder } from '../../common/auth/permission-catalog';
import type { JwtPayload } from '../../common/auth/auth-user';
import { deviceSessionActive } from '../../common/auth/device-session';
import { ssoSessionActive, ssoVersionMatches } from '../../common/auth/sso-session';
import { corsOrigins } from '../../common/config/cors';
import { RealtimeEmitterService } from '../../common/realtime-bus/realtime-emitter.service';
import { REALTIME_NAMESPACE, type BroadcastBus, type BroadcastTarget } from '../../common/realtime-bus/realtime-bus.types';
import { isRecord } from '../../common/validation/record';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { Roles, Users } from '../../db/schema';
import { USER_STATUS } from '../auth/lockout';
import { activeLeaderTeam } from '../mobile/team-scope.query';
import type { SessionRevocation } from '../users/session-revocation.notifier';
import { deviceRoom, roomsForClient, ssoSessionRoom, teamRoom, userRoom } from './realtime-rooms';
import type { TeamId, UserDeviceId, UserId } from '../../db/ids';
import { tokenIds } from '../../common/auth/token-ids';

export type LeaderMove = { teamId: TeamId; fromUserIds: UserId[]; fromTeamIds: TeamId[]; toUserId: UserId };

type SocketAccess = PermissionHolder & { teamId: string | null };
const NO_ACCESS: SocketAccess = { roleCode: 'VIEWER', permissions: [], teamId: null };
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
    if (!user) {
      client.disconnect(true);
      return;
    }
    if (user.ssoVersion !== null) {
      await client.join(ssoSessionRoom(user.sub, user.ssoVersion ?? 0));
      if (!(await ssoSessionActive(this.db, tokenIds(user).userId, user.ssoVersion))) {
        client.disconnect(true);
        return;
      }
    }
    await client.join(
      roomsForClient({
        ...(access ?? NO_ACCESS),
        sub: user.sub,
        userDeviceId: user.did ?? null,
      }),
    );
  }

  moveTeamRoom(move: LeaderMove): void {
    const bus = this.bus;
    if (!bus) return;
    const target = (userId: UserId) => {
      const room = userRoom(userId);
      return bus.in ? bus.in(room) : bus.to(room);
    };
    try {
      for (const userId of move.fromUserIds) this.leave(target(userId), teamRoom(move.teamId));
      const to = target(move.toUserId);
      if (move.fromTeamIds.length) this.leave(to, move.fromTeamIds.map((id) => teamRoom(id)));
      if (!to.socketsJoin) throw new Error('bus cannot join rooms');
      to.socketsJoin(teamRoom(move.teamId));
    } catch (error) {
      this.logger.warn(`failed to move realtime team room of team ${move.teamId}: ${String(error)}`);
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
    const { userId, userDeviceId } = tokenIds(payload);
    const [user] = await this.db
      .select({ Id: Users.Id, RoleId: Users.RoleId, RoleCode: Roles.Code, SsoEnabled: Users.SsoEnabled, SsoVersion: Users.SsoVersion })
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(and(eq(Users.Id, userId), eq(Users.IsDeleted, false), eq(Users.Status, USER_STATUS.ACTIVE)))
      .limit(1);
    if (!user) throw new Error('account not active');
    if (userDeviceId !== null && !(await deviceSessionActive(this.db, user.Id, userDeviceId, payload.deviceSessionVersion ?? 0))) throw new Error('device session revoked');
    if (!ssoVersionMatches(user.SsoEnabled, user.SsoVersion, payload.ssoVersion)) throw new Error('SSO session revoked');
    socket.data.user = payload;
    const permissions = await new PermissionCheckService(this.db).roleGrants(user.RoleId, user.RoleCode);
    const team = isTeamScoped(user.RoleCode) ? await activeLeaderTeam(this.db, user.Id) : null;
    const access: SocketAccess = { roleCode: user.RoleCode, permissions, teamId: team ? String(team.id) : null };
    socket.data.access = access;
  }
}
