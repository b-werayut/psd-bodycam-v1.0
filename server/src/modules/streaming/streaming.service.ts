import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { AuthUser } from '../../common/auth/auth-user';
import { deviceSessionActive } from '../../common/auth/device-session';
import { PermissionCheckService } from '../../common/auth/permission-check.service';
import { isTeamScoped, type PermissionCode, type RoleCode } from '../../common/auth/permission-catalog';
import { AppException } from '../../common/errors/app-exception';
import { describeError } from '../../common/errors/describe-error';
import { SettingsService } from '../../common/settings/settings.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { Devices, Roles, StreamingSessions as Sessions, Users } from '../../db/schema';
import { hiddenFrom, visibleDeviceCondition, type DeviceViewer } from '../devices/device-visibility';
import { TeamScopeService } from '../mobile/team-scope.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { LiveStreamProvider } from './live-stream.provider';
import { RecordingProvider } from './recording-provider';
import { assertRecordingRange, assertRecordingSearchRange } from './recording-range';
import { looksLikePlaylist, rewritePlaylist } from './hls-rewrite';
import { openUrl, sealUrl, streamUrlKey } from './url-seal';
import { firstRow } from '../../common/validation/present';
import type { DeviceId, StreamingSessionId, UserId } from '../../db/ids';

type SessionRow = typeof Sessions.$inferSelect;
type Access = { roleCode: RoleCode; grants: PermissionCode[] };
const OPEN = [1, 2];
const LIVE = 1;
const TEAM_SCOPE_RECHECK_MS = 15_000;
const gone = () => new AppException(404, 'STREAM_NOT_FOUND', 'จอภาพนี้ปิดหรือหมดอายุแล้ว');
const deviceNotFound = () => new AppException(404, 'DEVICE_NOT_FOUND', 'ไม่พบกล้อง');
const teamScoped = (access: Access) => isTeamScoped(access.roleCode);
const viewerOf = (access: Access): DeviceViewer => ({ roleCode: access.roleCode, permissions: access.grants });

@Injectable()
export class StreamingService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private readonly logger = new Logger(StreamingService.name);
  private readonly key = streamUrlKey();
  private readonly teamScopeChecks = new Map<string, { ok: boolean; checkedAt: number }>();
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly settings: SettingsService,
    private readonly permissions: PermissionCheckService,
    private readonly provider: LiveStreamProvider,
    private readonly recordings: RecordingProvider,
    private readonly realtime: RealtimeGateway,
    private readonly teamScope: TeamScopeService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      this.pruneTeamScopeChecks();
      void this.expireIdle().catch((error: unknown) =>
        this.logger.warn(`failed to expire idle stream sessions: ${describeError(error)}`),
      );
    }, 30_000);
    this.timer.unref();
  }
  onModuleDestroy(): void { clearInterval(this.timer); }

  private notify(row: SessionRow): void {
    try { this.realtime.bus?.to(`user:${row.UserId}`).emit('stream:status', { sessionToken: row.SessionToken, deviceId: String(row.DeviceId), status: row.Status, endReason: row.EndReason }); }
    catch { this.logger.warn('failed to push stream status via realtime'); }
  }

  private async currentAccess(row: SessionRow, vendorMissingSince: Date | null): Promise<boolean> {
    if (row.SessionType !== LIVE) {
      const access = await this.accessWith(row.UserId, 'playback:view');
      return !!access && !hiddenFrom(viewerOf(access), { vendorMissingSince });
    }
    const access = await this.accessOf(row.UserId);
    if (!access?.grants.includes('streaming:view-live')) return false;
    if (hiddenFrom(viewerOf(access), { vendorMissingSince })) return false;
    return !teamScoped(access) || this.teamLiveStillAllowed(row);
  }

  private async phoneStillBound(row: SessionRow): Promise<boolean> {
    return row.UserDeviceId === null || deviceSessionActive(this.db, row.UserId, row.UserDeviceId, row.DeviceSessionVersion ?? 0);
  }

  private async teamLiveStillAllowed(row: SessionRow): Promise<boolean> {
    const cached = this.teamScopeChecks.get(row.SessionToken);
    if (cached && Date.now() - cached.checkedAt < TEAM_SCOPE_RECHECK_MS) return cached.ok;
    const ok = await this.teamScope.canViewDevice({ userId: row.UserId, deviceId: row.DeviceId });
    this.teamScopeChecks.set(row.SessionToken, { ok, checkedAt: Date.now() });
    return ok;
  }

  private pruneTeamScopeChecks(): void {
    const now = Date.now();
    for (const [token, check] of this.teamScopeChecks) {
      if (now - check.checkedAt >= TEAM_SCOPE_RECHECK_MS) this.teamScopeChecks.delete(token);
    }
  }

  private async accessOf(userId: UserId): Promise<Access | null> {
    const [user] = await this.db.select({ roleId: Users.RoleId, roleCode: Roles.Code })
      .from(Users).innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(and(eq(Users.Id, userId), eq(Users.Status, 1), eq(Users.IsDeleted, false)));
    if (!user) return null;
    const roleCode = user.roleCode;
    return { roleCode, grants: await this.permissions.roleGrants(user.roleId, roleCode) };
  }

  private async accessWith(userId: UserId, permission: PermissionCode): Promise<Access | null> {
    const access = await this.accessOf(userId);
    return access && !teamScoped(access) && access.grants.includes(permission) ? access : null;
  }

  async searchRecordings(user: AuthUser, query: { deviceId: string; from: string; to: string }) {
    const from = new Date(query.from);
    const to = new Date(query.to);
    assertRecordingSearchRange(from, to);
    const access = await this.accessWith(user.id, 'playback:view');
    if (!access) throw new AppException(403, 'FORBIDDEN', 'ไม่มีสิทธิ์ดูวิดีโอย้อนหลัง');
    const [device] = await this.db.select({ vendorDeviceId: Devices.VendorDeviceId }).from(Devices)
      .where(and(eq(Devices.Id, BigInt(query.deviceId)), eq(Devices.IsDeleted, false), visibleDeviceCondition(viewerOf(access))));
    if (!device) throw new AppException(404, 'DEVICE_NOT_FOUND', 'ไม่พบกล้อง');
    try {
      const files = await this.recordings.search(device.vendorDeviceId, from, to);
      return {
        data: files.map((f) => ({ startAt: f.startAt.toISOString(), endAt: f.endAt.toISOString(), durationSeconds: f.durationSeconds, workOrder: null })),
        from: from.toISOString(),
        to: to.toISOString(),
      };
    } catch (error) {
      this.logger.warn(`DSS recording search failed: ${describeError(error)}`);
      throw new AppException(502, 'RECORDING_SEARCH_FAILED', 'ค้นหาวิดีโอย้อนหลังจาก DSS ไม่สำเร็จ ลองอีกครั้ง');
    }
  }

  async startLive(user: AuthUser, deviceCode: string, channel = 1) {
    if (!await this.settings.getBool('streaming.enabled')) throw new AppException(403, 'STREAMING_DISABLED', 'ระบบปิดการดูภาพสดไว้');
    const access = await this.accessOf(user.id);
    if (!access?.grants.includes('streaming:view-live')) throw new AppException(403, 'FORBIDDEN', 'ไม่มีสิทธิ์ดูภาพสด');
    const [device] = await this.db.select().from(Devices)
      .where(and(eq(Devices.DeviceCode, deviceCode), eq(Devices.IsDeleted, false), visibleDeviceCondition(viewerOf(access))));
    if (!device) throw deviceNotFound();
    if (teamScoped(access) && !await this.teamScope.canViewDevice({ userId: user.id, deviceId: device.Id })) throw deviceNotFound();
    if (!device.StreamingEnabled || device.Status === 4) throw new AppException(403, 'DEVICE_STREAM_DISABLED', 'กล้องนี้ไม่อนุญาตให้ดูภาพสด');
    const reserved = await this.reserve(user, device.Id, channel, {});
    try {
      const ticket = await this.provider.requestLive(device.VendorDeviceId, channel);
      return await this.activate(reserved.Id, device, channel, ticket);
    } catch (error) {
      await this.fail(reserved.Id, 'DSS ไม่สามารถเปิดภาพสดได้');
      if (error instanceof AppException) throw error;
      this.logger.warn('DSS failed to open live stream');
      throw new AppException(502, 'STREAM_START_FAILED', 'ขอภาพสดจาก DSS ไม่สำเร็จ ลองอีกครั้ง');
    }
  }

  private async reserve(user: AuthUser, deviceId: DeviceId, channel: number, extra: { sessionType?: number; playbackStartAt?: Date; playbackEndAt?: Date }): Promise<SessionRow> {
    const limit = await this.settings.getInt('streaming.max-concurrent-per-user');
    await this.expireIdle();
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`bwc-stream:${user.id}`}, 0))`);
      const count = firstRow(await tx.select({ n: sql<number>`count(*)::int` }).from(Sessions).where(and(eq(Sessions.UserId, user.id), inArray(Sessions.Status, OPEN))));
      if (count.n >= limit) throw new AppException(429, 'STREAM_QUOTA_EXCEEDED', `เปิดดูพร้อมกันได้ไม่เกิน ${limit} จอ`, { limit });
      const row = firstRow(await tx.insert(Sessions).values({
        DeviceId: deviceId, UserId: user.id, UserDeviceId: user.userDeviceId ?? null, DeviceSessionVersion: user.userDeviceSessionVersion ?? null, Channel: channel, SessionToken: randomBytes(32).toString('base64url'), Protocol: 1,
        SessionType: extra.sessionType ?? 1, PlaybackStartAt: extra.playbackStartAt, PlaybackEndAt: extra.playbackEndAt,
      }).returning());
      return row;
    });
  }

  private async fail(reservedId: StreamingSessionId, message: string): Promise<void> {
    await this.db.update(Sessions).set({ Status: 4, EndedAt: new Date(), EndReason: 3, ErrorMessage: message })
      .where(and(eq(Sessions.Id, reservedId), eq(Sessions.Status, 1)));
  }

  private async activate(reservedId: StreamingSessionId, device: typeof Devices.$inferSelect, channel: number, ticket: { vendorUrl: string; vendorSessionId: string }) {
    const [active] = await this.db.update(Sessions).set({ Status: 2, VendorSessionId: ticket.vendorSessionId, StartedAt: new Date(), LastAccessAt: new Date() })
      .where(and(eq(Sessions.Id, reservedId), eq(Sessions.Status, 1))).returning();
    if (!active) throw gone();
    this.notify(active);
    return { sessionToken: active.SessionToken, protocol: 1, device: { id: String(device.Id), deviceCode: device.DeviceCode, deviceName: device.Name }, channel,
      playbackUrl: this.playbackUrl(active.SessionToken, ticket.vendorUrl), idleTimeoutSeconds: await this.settings.getInt('streaming.url-ttl-seconds') };
  }

  async startPlayback(user: AuthUser, input: { deviceCode: string; startAt: string; endAt: string; channel?: number }) {
    const channel = input.channel ?? 1;
    const startAt = new Date(input.startAt);
    const endAt = new Date(input.endAt);
    assertRecordingRange(startAt, endAt);
    if (!await this.settings.getBool('streaming.enabled')) throw new AppException(403, 'STREAMING_DISABLED', 'ระบบปิดการดูวิดีโอไว้');
    const access = await this.accessWith(user.id, 'playback:view');
    if (!access) throw new AppException(403, 'FORBIDDEN', 'ไม่มีสิทธิ์ดูวิดีโอย้อนหลัง');
    const [device] = await this.db.select().from(Devices)
      .where(and(eq(Devices.DeviceCode, input.deviceCode), eq(Devices.IsDeleted, false), visibleDeviceCondition(viewerOf(access))));
    if (!device) throw new AppException(404, 'DEVICE_NOT_FOUND', 'ไม่พบกล้อง');
    if (!device.StreamingEnabled) throw new AppException(403, 'DEVICE_STREAM_DISABLED', 'กล้องนี้ไม่อนุญาตให้ดูภาพ');
    const reserved = await this.reserve(user, device.Id, channel, { sessionType: 2, playbackStartAt: startAt, playbackEndAt: endAt });
    try {
      const ticket = await this.recordings.requestPlayback(device.VendorDeviceId, startAt, endAt);
      if (ticket === 'no-recordings') {
        await this.fail(reserved.Id, 'ไม่พบไฟล์บันทึกในช่วงเวลานี้');
        throw new AppException(404, 'RECORDING_NOT_FOUND', 'ไม่พบไฟล์บันทึกในช่วงเวลานี้');
      }
      return await this.activate(reserved.Id, device, channel, ticket);
    } catch (error) {
      await this.fail(reserved.Id, 'DSS ไม่สามารถเปิดวิดีโอย้อนหลังได้');
      if (error instanceof AppException) throw error;
      this.logger.warn('DSS failed to open playback');
      throw new AppException(502, 'PLAYBACK_START_FAILED', 'เปิดวิดีโอย้อนหลังจาก DSS ไม่สำเร็จ ลองอีกครั้ง');
    }
  }

  async mySessions(user: AuthUser) {
    await this.expireIdle();
    const rows = await this.db.select().from(Sessions).where(and(eq(Sessions.UserId, user.id), inArray(Sessions.Status, OPEN)));
    return { data: rows.map((r) => ({ sessionToken: r.SessionToken, deviceId: String(r.DeviceId), channel: r.Channel, protocol: 1, sessionType: r.SessionType, status: r.Status, requestedAt: r.RequestedAt, startedAt: r.StartedAt, lastAccessAt: r.LastAccessAt, endedAt: r.EndedAt, durationSeconds: r.DurationSeconds, endReason: r.EndReason, errorMessage: r.ErrorMessage })), limit: await this.settings.getInt('streaming.max-concurrent-per-user') };
  }

  async stop(user: AuthUser, token: string) {
    const [row] = await this.db.select().from(Sessions).where(and(eq(Sessions.SessionToken, token), eq(Sessions.UserId, user.id)));
    if (!row) throw gone();
    await this.end(row, 1);
    return { success: true };
  }

  private async end(row: SessionRow, reason: number) {
    this.teamScopeChecks.delete(row.SessionToken);
    const [ended] = await this.db.update(Sessions).set({ Status: 3, EndReason: reason, EndedAt: new Date(), DurationSeconds: row.StartedAt ? Math.max(0, Math.floor((Date.now() - row.StartedAt.getTime()) / 1000)) : 0 })
      .where(and(eq(Sessions.Id, row.Id), inArray(Sessions.Status, OPEN))).returning();
    if (ended) this.notify(ended);
  }

  async expireIdle(): Promise<void> {
    const seconds = await this.settings.getInt('streaming.url-ttl-seconds');
    const expired = await this.db.update(Sessions).set({ Status: 3, EndReason: 2, EndedAt: new Date(), DurationSeconds: sql`greatest(0, extract(epoch from (now() - coalesce(${Sessions.StartedAt}, ${Sessions.RequestedAt})))::int)` })
      .where(and(inArray(Sessions.Status, OPEN), sql`coalesce(${Sessions.LastAccessAt}, ${Sessions.StartedAt}, ${Sessions.RequestedAt}) < now() - ${seconds} * interval '1 second'`)).returning();
    for (const row of expired) this.notify(row);
  }

  private seal(token: string, url: string) {
    this.provider.assertAllowed(url);
    return sealUrl(url, this.key, token);
  }

  private playbackUrl(token: string, url: string) {
    return `/api/streams/${token}/playlist.m3u8?s=${this.seal(token, url)}`;
  }

  private playlistEntryUrl(token: string, url: string) {
    return `segment?s=${this.seal(token, url)}`;
  }

  async media(token: string, sealed: string, range?: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token) || !sealed || sealed.length > 8192) throw gone();
    const [row] = await this.db.select().from(Sessions).where(and(eq(Sessions.SessionToken, token), eq(Sessions.Status, 2)));
    if (!row) throw gone();
    const seconds = await this.settings.getInt('streaming.url-ttl-seconds');
    if (Date.now() - (row.LastAccessAt ?? row.StartedAt ?? row.RequestedAt).getTime() > seconds * 1000) { await this.end(row, 2); throw gone(); }
    const [device] = await this.db.select({ enabled: Devices.StreamingEnabled, status: Devices.Status, deleted: Devices.IsDeleted, missingSince: Devices.VendorMissingSince }).from(Devices).where(eq(Devices.Id, row.DeviceId));
    if (!device || device.deleted || !device.enabled || (row.SessionType === 1 && device.status === 4) || !await this.settings.getBool('streaming.enabled') || !await this.currentAccess(row, device.missingSince) || !await this.phoneStillBound(row)) {
      await this.end(row, 4); throw gone();
    }
    let url: string;
    try { url = openUrl(sealed, this.key, token); this.provider.assertAllowed(url); } catch { throw gone(); }
    try {
      const media = await this.provider.fetchMedia(url, range);
      const [touched] = await this.db.update(Sessions).set({ LastAccessAt: new Date() }).where(and(eq(Sessions.Id, row.Id), eq(Sessions.Status, 2))).returning({ id: Sessions.Id });
      if (!touched) throw gone();
      const text = media.body.subarray(0, 1024).toString('utf8');
      if (looksLikePlaylist(media.contentType, text)) {
        return { ...media, status: 200, contentRange: null, contentType: 'application/vnd.apple.mpegurl', body: Buffer.from(rewritePlaylist(media.body.toString('utf8'), { baseUrl: media.url, toProxyUrl: (absolute) => this.playlistEntryUrl(token, absolute) })) };
      }
      return { ...media, contentType: media.contentType === 'application/octet-stream' && /\.ts(?:\?|$)/i.test(media.url) ? 'video/mp2t' : media.contentType };
    } catch (error) {
      if (error instanceof AppException) throw error;
      throw new AppException(502, 'STREAM_MEDIA_FAILED', 'DSS ยังไม่มีภาพสด ลองใหม่');
    }
  }
}
