import { Inject, Logger } from '@nestjs/common';
import { type OnGatewayConnection, type OnGatewayInit, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { and, eq } from 'drizzle-orm';
import type { Namespace, Server, Socket } from 'socket.io';
import { verifyAccessToken } from '../../common/auth/access-token';
import { PermissionCheckService } from '../../common/auth/permission-check.service';
import type { RoleCode } from '../../common/auth/permission-catalog';
import type { JwtPayload } from '../../common/auth/auth-user';
import { corsOrigins } from '../../common/config/cors';
import { RealtimeEmitterService } from '../../common/realtime-bus/realtime-emitter.service';
import { REALTIME_NAMESPACE, type BroadcastBus } from '../../common/realtime-bus/realtime-bus.types';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { Roles, Users } from '../../db/schema';
import { USER_STATUS } from '../auth/lockout';
import type { SessionRevocation } from '../users/session-revocation.notifier';
import { roomsForClient, userRoom } from './realtime-rooms';

export const REALTIME_UNAUTHORIZED = 'unauthorized';

@WebSocketGateway({ namespace: REALTIME_NAMESPACE, cors: { origin: corsOrigins(), credentials: true } })
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger(RealtimeGateway.name);
  private warnedNoBus = false;

  @WebSocketServer()
  server!: Server;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly emitter: RealtimeEmitterService,
  ) {}

  afterInit(namespace: Namespace): void {
    namespace.use((socket, next) => {
      this.authenticate(socket).then(
        () => next(),
        () => next(new Error(REALTIME_UNAUTHORIZED)),
      );
    });
  }

  async handleConnection(client: Socket): Promise<void> {
    const user = client.data.user as JwtPayload | undefined;
    if (!user) {
      client.disconnect(true);
      return;
    }
    const access = client.data.access as { roleCode: string; permissions: string[] } | undefined;
    await client.join(roomsForClient({ sub: user.sub, roleCode: access?.roleCode ?? '', permissions: access?.permissions ?? [] }));
  }

  revokeUserSessions(userId: bigint, payload: SessionRevocation): void {
    const bus = this.bus;
    if (!bus) return;
    try {
      bus.to(userRoom(userId)).emit('session:revoked', payload);
      bus.to(userRoom(userId)).disconnectSockets?.(true);
    } catch (error) {
      this.logger.warn(`failed to revoke session of user ${userId} via realtime: ${String(error)}`);
    }
  }

  get bus(): BroadcastBus | null {
    if (this.server) return this.server;
    const emitterBus = this.emitter.bus;
    if (emitterBus) return emitterBus;
    if (!this.warnedNoBus) {
      this.warnedNoBus = true;
      this.logger.warn('this process has neither a Socket.IO server nor a Redis emitter - skipping realtime push');
    }
    return null;
  }

  private async authenticate(socket: Socket): Promise<void> {
    const token = socket.handshake.auth?.token as string | undefined;
    if (!token) throw new Error('missing token');
    const payload = await verifyAccessToken(token);
    if (!payload) throw new Error('invalid token');
    const [user] = await this.db
      .select({ Id: Users.Id, RoleId: Users.RoleId, RoleCode: Roles.Code })
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(and(eq(Users.Id, BigInt(payload.sub)), eq(Users.IsDeleted, false), eq(Users.Status, USER_STATUS.ACTIVE)))
      .limit(1);
    if (!user) throw new Error('account not active');
    socket.data.user = payload;
    const permissions = await new PermissionCheckService(this.db).roleGrants(user.RoleId, user.RoleCode as RoleCode);
    socket.data.access = { roleCode: user.RoleCode, permissions };
  }
}
