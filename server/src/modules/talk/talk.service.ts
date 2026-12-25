import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { AuditWriterService } from '../../common/audit/audit-writer.service';
import type { AuthUser } from '../../common/auth/auth-user';
import { PermissionCheckService } from '../../common/auth/permission-check.service';
import { AppException } from '../../common/errors/app-exception';
import { describeError, errorMessage } from '../../common/errors/describe-error';
import { SettingsService } from '../../common/settings/settings.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { Devices, Roles, StreamingSessions, TalkSessions, Users } from '../../db/schema';
import { USER_STATUS } from '../auth/lockout';
import { hiddenFrom, visibleDeviceCondition, type DeviceViewer } from '../devices/device-visibility';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { userRoom } from '../realtime/realtime-rooms';
import {
  TALK_PROVIDER,
  TalkProviderError,
  type TalkProvider,
  type TalkStartResult,
} from './provider/talk-provider.interface';
import {
  TALK_CLOSE_CODE,
  TALK_END_REASON,
  TALK_IDLE_EXPIRE_MS,
  TALK_MESSAGE,
  TALK_OPEN_STATUSES,
  TALK_STATUS,
  TALK_VENDOR_CODE,
  talkBusyMessage,
  type TalkEndReason,
} from './talk-constants';
import {
  consumeTalkTicket,
  createTalkTicket,
  talkTicketExpiresAt,
  talkWsUrl,
  type TalkSessionRow,
} from './talk-ticket';
import { uniqueViolationOf } from '../../common/errors/pg-error';
import { firstRow } from '../../common/validation/present';
import { isTeamScoped } from '../../common/auth/permission-catalog';
import type { DeviceId, StreamingSessionId, TalkSessionId, UserId } from '../../db/ids';

const TALK_PERMISSION = 'streaming:talk';
const DEVICE_RETIRED = 4;
const LIVE_SESSION_TYPE = 1;
const LIVE_ACTIVE = 2;
const IDLE_SWEEP_MS = 30_000;
const DEVICE_OPEN_INDEX = 'UX_Talk_Device_Open';
const USER_OPEN_INDEX = 'UX_Talk_User_Open';

const activeLive = () => and(
  eq(StreamingSessions.SessionType, LIVE_SESSION_TYPE),
  eq(StreamingSessions.Status, LIVE_ACTIVE),
);

const ownVisibleLive = (userId: UserId, viewer: DeviceViewer) => and(
  activeLive(),
  eq(StreamingSessions.UserId, userId),
  eq(Devices.IsDeleted, false),
  visibleDeviceCondition(viewer),
);

export type TalkClosedBy = 'browser' | 'vendor' | 'system';

export type TalkStopAudit = { closeCode: number | null; closedBy: TalkClosedBy };

export type TalkVerdict = { ok: true } | { ok: false; closeCode: number };

export type StartTalkResult = {
  talkSessionId: string;
  wsUrl: string;
  uplinkSampleRate: number;
  downlinkSampleRate: number;
  frameMs: number;
  maxSeconds: number;
};

export type StopTalkResult = {
  talkSessionId: string;
  status: number;
  endReason: number | null;
  durationSeconds: number | null;
};

type LiveTarget = {
  liveId: StreamingSessionId;
  deviceId: DeviceId;
  deviceCode: string;
  vendorDeviceId: string;
  deviceStatus: number;
  streamingEnabled: boolean;
};

const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`;
const deviceBusy = (name: string | null) => new AppException(409, 'TALK_DEVICE_BUSY', talkBusyMessage(name));
const alreadyStarting = () => new AppException(409, 'TALK_ALREADY_STARTING', TALK_MESSAGE.ALREADY_STARTING);
const userBusy = () => new AppException(409, 'TALK_USER_BUSY', TALK_MESSAGE.USER_BUSY);

@Injectable()
export class TalkService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TalkService.name);
  private idleTimer?: ReturnType<typeof setInterval>;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    @Inject(TALK_PROVIDER) private readonly provider: TalkProvider,
    private readonly settings: SettingsService,
    private readonly permissions: PermissionCheckService,
    private readonly audit: AuditWriterService,
    private readonly realtime: RealtimeGateway,
  ) {}

  onModuleInit(): void {
    this.idleTimer = setInterval(() => {
      void this.expireStaleTalks().catch((error: unknown) =>
        this.logger.warn(`TalkIdle failed: ${describeError(error)}`),
      );
    }, IDLE_SWEEP_MS);
    this.idleTimer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.idleTimer);
  }

  async occupancy(user: AuthUser) {
    if (!(await this.settings.getBool('streaming.enabled'))) return [];
    const viewer = await this.talkViewer(user.id);
    if (!viewer?.permissions.includes('streaming:view-live')) return [];
    const calls = await this.db
      .selectDistinct({
        deviceCode: Devices.DeviceCode,
        firstName: Users.FirstName,
        lastName: Users.LastName,
        status: TalkSessions.Status,
      })
      .from(StreamingSessions)
      .innerJoin(Devices, eq(Devices.Id, StreamingSessions.DeviceId))
      .innerJoin(TalkSessions, eq(TalkSessions.DeviceId, Devices.Id))
      .innerJoin(Users, eq(Users.Id, TalkSessions.UserId))
      .where(and(
        ownVisibleLive(user.id, viewer),
        eq(Devices.StreamingEnabled, true),
        ne(Devices.Status, DEVICE_RETIRED),
        inArray(TalkSessions.Status, TALK_OPEN_STATUSES),
      ));
    return calls.map((call) => ({
      deviceCode: call.deviceCode,
      speakerName: fullName(call).trim(),
      connecting: call.status === TALK_STATUS.REQUESTED,
    }));
  }

  private async notifyViewers(deviceId: DeviceId): Promise<void> {
    try {
      const bus = this.realtime.bus;
      if (!bus) return;
      const viewers = await this.db
        .selectDistinct({ id: StreamingSessions.UserId })
        .from(StreamingSessions)
        .where(and(activeLive(), eq(StreamingSessions.DeviceId, deviceId)));
      for (const viewer of viewers) bus.to(userRoom(viewer.id)).emit('talk:changed');
    } catch (error) {
      this.logger.warn(`Talk notification failed: ${describeError(error)}`);
    }
  }

  async start(user: AuthUser, streamSessionToken: string): Promise<StartTalkResult> {
    if (!(await this.settings.getBool('streaming.enabled'))) {
      throw new AppException(403, 'STREAMING_DISABLED', 'ระบบปิดการดูภาพสดไว้');
    }
    const viewer = await this.talkViewer(user.id);
    if (!viewer) {
      throw new AppException(403, 'FORBIDDEN', TALK_MESSAGE.DENIED);
    }
    const live = await this.findOwnActiveLive(user.id, streamSessionToken, viewer);
    if (!live.streamingEnabled || live.deviceStatus === DEVICE_RETIRED) {
      throw new AppException(403, 'DEVICE_STREAM_DISABLED', 'กล้องนี้ไม่อนุญาตให้ดูภาพสด');
    }
    await this.releaseOpenTalk(live.deviceId, user.id);
    await this.assertUserFree(user.id, live.deviceId);

    const maxSeconds = await this.settings.getInt('streaming.talk-max-seconds');
    const requested = await this.insertRequested(live, user.id);
    await this.notifyViewers(live.deviceId);

    let started: TalkStartResult;
    try {
      started = await this.provider.start({ vendorDeviceId: live.vendorDeviceId, maxSeconds });
    } catch (error) {
      throw await this.failStart(requested, live.deviceCode, error);
    }

    const ticket = createTalkTicket();
    const startedAt = new Date();
    const [active] = await this.db
      .update(TalkSessions)
      .set({
        Status: TALK_STATUS.ACTIVE,
        StartedAt: startedAt,
        LastAccessAt: startedAt,
        VendorTalkId: started.talkId,
        UplinkSampleRate: started.uplinkSampleRate,
        FrameMs: started.frameMs,
        TicketHash: ticket.hash,
        TicketExpiresAt: talkTicketExpiresAt(startedAt),
      })
      .where(and(eq(TalkSessions.Id, requested.Id), eq(TalkSessions.Status, TALK_STATUS.REQUESTED)))
      .returning({ Id: TalkSessions.Id });
    if (!active) {
      await this.stopVendor(started.talkId);
      throw new AppException(502, 'TALK_START_FAILED', TALK_MESSAGE.SYSTEM_ERROR);
    }
    await this.notifyViewers(live.deviceId);

    return {
      talkSessionId: requested.Id.toString(),
      wsUrl: talkWsUrl(ticket.value),
      uplinkSampleRate: started.uplinkSampleRate,
      downlinkSampleRate: started.downlinkSampleRate,
      frameMs: started.frameMs,
      maxSeconds,
    };
  }

  async stop(user: AuthUser, talkSessionId: TalkSessionId): Promise<StopTalkResult> {
    const [row] = await this.db
      .select()
      .from(TalkSessions)
      .where(and(eq(TalkSessions.Id, talkSessionId), eq(TalkSessions.UserId, user.id)))
      .limit(1);
    if (!row) throw new AppException(404, 'TALK_NOT_FOUND', TALK_MESSAGE.NOT_FOUND);
    if (!TALK_OPEN_STATUSES.includes(row.Status)) return toStopResult(row);

    const ended = await this.end(row, TALK_END_REASON.USER_STOPPED);
    if (ended) {
      await this.stopVendor(row.VendorTalkId);
      return toStopResult(ended);
    }
    const latest = firstRow(await this.db.select().from(TalkSessions).where(eq(TalkSessions.Id, row.Id)).limit(1));
    return toStopResult(latest);
  }

  consumeTicket(ticket: string): Promise<TalkSessionRow | null> {
    return consumeTalkTicket(this.db, ticket);
  }

  async revalidate(talkSessionId: TalkSessionId, now: Date = new Date()): Promise<TalkVerdict> {
    const [state] = await this.db
      .select({
        row: TalkSessions,
        userStatus: Users.Status,
        userDeleted: Users.IsDeleted,
        roleId: Users.RoleId,
        roleCode: Roles.Code,
        liveStatus: StreamingSessions.Status,
        deviceStatus: Devices.Status,
        deviceDeleted: Devices.IsDeleted,
        deviceMissingSince: Devices.VendorMissingSince,
        streamingEnabled: Devices.StreamingEnabled,
      })
      .from(TalkSessions)
      .innerJoin(Users, eq(Users.Id, TalkSessions.UserId))
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .innerJoin(StreamingSessions, eq(StreamingSessions.Id, TalkSessions.StreamingSessionId))
      .innerJoin(Devices, eq(Devices.Id, TalkSessions.DeviceId))
      .where(eq(TalkSessions.Id, talkSessionId))
      .limit(1);
    if (!state || state.row.Status !== TALK_STATUS.ACTIVE) {
      return { ok: false, closeCode: TALK_CLOSE_CODE.STOPPED };
    }

    const stateAllowed =
      (await this.settings.getBool('streaming.enabled')) &&
      state.userStatus === USER_STATUS.ACTIVE &&
      !state.userDeleted &&
      !isTeamScoped(state.roleCode) &&
      state.liveStatus === LIVE_ACTIVE &&
      state.deviceStatus !== DEVICE_RETIRED &&
      !state.deviceDeleted &&
      state.streamingEnabled;
    const grants = stateAllowed ? await this.permissions.roleGrants(state.roleId, state.roleCode) : [];
    const permitted =
      stateAllowed &&
      grants.includes(TALK_PERMISSION) &&
      !hiddenFrom({ roleCode: state.roleCode, permissions: grants }, { vendorMissingSince: state.deviceMissingSince });

    if (!permitted) {
      await this.endWithAudit(
        state.row,
        TALK_END_REASON.POLICY_DISABLED,
        { closeCode: TALK_CLOSE_CODE.POLICY, closedBy: 'system' },
        now,
      );
      return { ok: false, closeCode: TALK_CLOSE_CODE.POLICY };
    }

    await this.db
      .update(TalkSessions)
      .set({ LastAccessAt: now })
      .where(and(eq(TalkSessions.Id, talkSessionId), eq(TalkSessions.Status, TALK_STATUS.ACTIVE)));
    return { ok: true };
  }

  async end(
    row: Pick<TalkSessionRow, 'Id' | 'StartedAt'>,
    reason: TalkEndReason,
    options: { now?: Date; failure?: string } = {},
  ): Promise<TalkSessionRow | null> {
    const now = options.now ?? new Date();
    const failure = options.failure;
    const [updated] = await this.db
      .update(TalkSessions)
      .set({
        Status: failure === undefined ? TALK_STATUS.ENDED : TALK_STATUS.FAILED,
        EndReason: reason,
        EndedAt: now,
        DurationSeconds: row.StartedAt
          ? Math.max(0, Math.round((now.getTime() - row.StartedAt.getTime()) / 1000))
          : null,
        TicketHash: null,
        ...(failure === undefined ? {} : { ErrorMessage: failure.slice(0, 500) }),
      })
      .where(and(eq(TalkSessions.Id, row.Id), inArray(TalkSessions.Status, TALK_OPEN_STATUSES)))
      .returning();
    if (updated) await this.notifyViewers(updated.DeviceId);
    return updated ?? null;
  }

  async endWithAudit(
    row: TalkSessionRow,
    reason: TalkEndReason,
    audit: TalkStopAudit,
    now: Date = new Date(),
  ): Promise<TalkSessionRow | null> {
    const ended = await this.end(row, reason, { now });
    if (ended) await this.auditStop(ended, audit);
    return ended;
  }

  async hangUp(row: TalkSessionRow, reason: TalkEndReason, audit: TalkStopAudit): Promise<void> {
    try {
      const ended = await this.endWithAudit(row, reason, audit);
      if (ended) await this.stopVendor(row.VendorTalkId);
    } catch (error) {
      this.logger.error(`hang up of call ${row.Id} failed: ${errorMessage(error)}. TalkIdle will close it later`);
    }
  }

  async expireStaleTalks(now: Date = new Date()): Promise<number> {
    const deadline = now.getTime() - TALK_IDLE_EXPIRE_MS;
    const open = await this.db
      .select()
      .from(TalkSessions)
      .where(inArray(TalkSessions.Status, TALK_OPEN_STATUSES));

    let closed = 0;
    for (const row of open) {
      const lastSeen = row.LastAccessAt ?? row.RequestedAt;
      if (lastSeen.getTime() > deadline) continue;
      const ended = await this.endWithAudit(
        row,
        TALK_END_REASON.EXPIRED,
        { closeCode: null, closedBy: 'system' },
        now,
      );
      if (!ended) continue;
      await this.stopVendor(row.VendorTalkId);
      closed += 1;
    }
    if (closed > 0) this.logger.warn(`expired ${closed} stale talk call(s)`);
    return closed;
  }

  private async talkViewer(userId: UserId): Promise<DeviceViewer | null> {
    const [user] = await this.db
      .select({ roleId: Users.RoleId, roleCode: Roles.Code })
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(and(eq(Users.Id, userId), eq(Users.Status, USER_STATUS.ACTIVE), eq(Users.IsDeleted, false)));
    if (!user || isTeamScoped(user.roleCode)) return null;
    const grants = await this.permissions.roleGrants(user.roleId, user.roleCode);
    return grants.includes(TALK_PERMISSION) ? { roleCode: user.roleCode, permissions: grants } : null;
  }

  private async findOwnActiveLive(userId: UserId, token: string, viewer: DeviceViewer): Promise<LiveTarget> {
    const [live] = await this.db
      .select({
        liveId: StreamingSessions.Id,
        deviceId: Devices.Id,
        deviceCode: Devices.DeviceCode,
        vendorDeviceId: Devices.VendorDeviceId,
        deviceStatus: Devices.Status,
        streamingEnabled: Devices.StreamingEnabled,
      })
      .from(StreamingSessions)
      .innerJoin(Devices, eq(Devices.Id, StreamingSessions.DeviceId))
      .where(
        and(
          eq(StreamingSessions.SessionToken, token),
          ownVisibleLive(userId, viewer),
        ),
      )
      .limit(1);
    if (!live) throw new AppException(404, 'TALK_LIVE_NOT_FOUND', TALK_MESSAGE.NO_LIVE);
    return live;
  }

  private async releaseOpenTalk(deviceId: DeviceId, userId: UserId): Promise<void> {
    const open = await this.db
      .select({ row: TalkSessions, firstName: Users.FirstName, lastName: Users.LastName })
      .from(TalkSessions)
      .innerJoin(Users, eq(Users.Id, TalkSessions.UserId))
      .where(and(eq(TalkSessions.DeviceId, deviceId), inArray(TalkSessions.Status, TALK_OPEN_STATUSES)));

    for (const { row, firstName, lastName } of open) {
      if (row.UserId === userId && row.Status === TALK_STATUS.REQUESTED) throw alreadyStarting();
      if (row.UserId !== userId) throw deviceBusy(fullName({ firstName, lastName }));
      await this.endWithAudit(row, TALK_END_REASON.USER_STOPPED, {
        closeCode: TALK_CLOSE_CODE.STOPPED,
        closedBy: 'system',
      });
      await this.stopVendor(row.VendorTalkId);
    }
  }

  private async assertUserFree(userId: UserId, deviceId: DeviceId): Promise<void> {
    const [other] = await this.db
      .select({ Id: TalkSessions.Id })
      .from(TalkSessions)
      .where(
        and(
          eq(TalkSessions.UserId, userId),
          ne(TalkSessions.DeviceId, deviceId),
          inArray(TalkSessions.Status, TALK_OPEN_STATUSES),
        ),
      )
      .limit(1);
    if (other) throw userBusy();
  }

  private async insertRequested(live: LiveTarget, userId: UserId): Promise<TalkSessionRow> {
    try {
      const row = firstRow(await this.db
        .insert(TalkSessions)
        .values({
          DeviceId: live.deviceId,
          UserId: userId,
          StreamingSessionId: live.liveId,
          Status: TALK_STATUS.REQUESTED,
        })
        .returning());
      return row;
    } catch (error) {
      const constraint = uniqueViolationOf(error)?.constraint;
      if (constraint === USER_OPEN_INDEX) throw userBusy();
      if (constraint === DEVICE_OPEN_INDEX) {
        const owner = await this.openTalkOwner(live.deviceId);
        if (owner?.userId === userId) throw alreadyStarting();
        throw deviceBusy(owner?.name ?? null);
      }
      throw error;
    }
  }

  private async openTalkOwner(deviceId: DeviceId): Promise<{ userId: UserId; name: string } | null> {
    const [owner] = await this.db
      .select({ userId: Users.Id, firstName: Users.FirstName, lastName: Users.LastName })
      .from(TalkSessions)
      .innerJoin(Users, eq(Users.Id, TalkSessions.UserId))
      .where(and(eq(TalkSessions.DeviceId, deviceId), inArray(TalkSessions.Status, TALK_OPEN_STATUSES)))
      .limit(1);
    return owner ? { userId: owner.userId, name: fullName(owner) } : null;
  }

  private async failStart(row: TalkSessionRow, deviceCode: string, error: unknown): Promise<AppException> {
    const known = error instanceof TalkProviderError ? error : null;
    const detail = errorMessage(error);
    await this.end(row, TALK_END_REASON.VENDOR_ERROR, { failure: detail });
    this.logger.error(`talk start on device '${deviceCode}' failed: ${detail}`);
    if (known?.vendorCode === TALK_VENDOR_CODE.BUSY) {
      return new AppException(409, 'TALK_DEVICE_BUSY', known.userMessage);
    }
    return new AppException(502, 'TALK_START_FAILED', known?.userMessage ?? TALK_MESSAGE.SYSTEM_ERROR);
  }

  private async stopVendor(talkId: string | null): Promise<void> {
    if (!talkId) return;
    try {
      await this.provider.stop(talkId);
    } catch (error) {
      this.logger.warn(`middleware stop of call ${talkId.slice(0, 6)}... failed: ${errorMessage(error)}`);
    }
  }

  private async auditStop(row: TalkSessionRow, audit: TalkStopAudit): Promise<void> {
    try {
      const actor = firstRow(await this.db
        .select({ username: Users.Username, roleCode: Roles.Code })
        .from(Users)
        .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
        .where(eq(Users.Id, row.UserId))
        .limit(1));
      await this.audit.insert({
        action: 'STOP_TALK',
        result: 1,
        resourceType: 'TalkSessions',
        resourceId: row.Id,
        userId: row.UserId,
        actorUsername: actor.username,
        actorRole: actor.roleCode,
        changes: {
          endReason: row.EndReason,
          closeCode: audit.closeCode,
          closedBy: audit.closedBy,
          durationSeconds: row.DurationSeconds,
        },
      });
    } catch (error) {
      this.logger.error(`STOP_TALK audit of call ${row.Id} failed: ${errorMessage(error)}`);
    }
  }
}

function toStopResult(row: TalkSessionRow): StopTalkResult {
  return {
    talkSessionId: row.Id.toString(),
    status: row.Status,
    endReason: row.EndReason,
    durationSeconds: row.DurationSeconds,
  };
}
