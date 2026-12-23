import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { AppException } from '../../common/errors/app-exception';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB, DrizzleExecutor } from '../../db/db.types';
import { PushTokens, RefreshTokens, UserDevices } from '../../db/schema';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { emitUsersChanged } from '../users/user-events';
import { REVOKE_REASON } from '../users/session-revocation.notifier';
import type { MobileDeviceDto } from './dto/mobile-device.dto';
import type { UpdateUserDeviceDto } from './dto/update-user-device.dto';
import { firstRow } from '../../common/validation/present';
import type { UserDeviceId, UserId } from '../../db/ids';

export type RegisteredDevice = { id: UserDeviceId; installationId: string };

export type UserDeviceView = {
  id: string;
  installationId: string;
  platform: number;
  deviceName: string | null;
  pushEnabled: boolean;
  isRevoked: boolean;
  lastSeenAt: string | null;
  createdAt: string;
  boundAt: string | null;
  pinLocked: boolean;
  biometricEnabled: boolean;
};

export type RevokedDevice = { id: string; revoked: true; revokedSessions: number; revokedPushTokens: number };

export const userDeviceNotFound = () => new AppException(404, 'USER_DEVICE_NOT_FOUND', 'ไม่พบเครื่องนี้');

const deviceColumns = {
  id: UserDevices.Id,
  installationId: UserDevices.InstallationId,
  platform: UserDevices.Platform,
  deviceName: UserDevices.DeviceName,
  pushEnabled: UserDevices.PushEnabled,
  isRevoked: UserDevices.IsRevoked,
  lastSeenAt: UserDevices.LastSeenAt,
  createdAt: UserDevices.CreatedAt,
  boundAt: UserDevices.BoundAt,
  pinLockedAt: UserDevices.PinLockedAt,
  biometricEnabled: sql<boolean>`${UserDevices.BiometricPublicKey} is not null`,
};

type DeviceRecord = {
  id: UserDeviceId;
  installationId: string;
  platform: number;
  deviceName: string | null;
  pushEnabled: boolean;
  isRevoked: boolean;
  lastSeenAt: Date | null;
  createdAt: Date;
  boundAt: Date | null;
  pinLockedAt: Date | null;
  biometricEnabled: boolean;
};

const toView = (row: DeviceRecord): UserDeviceView => ({
  id: row.id.toString(),
  installationId: row.installationId,
  platform: row.platform,
  deviceName: row.deviceName,
  pushEnabled: row.pushEnabled,
  isRevoked: row.isRevoked,
  lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
  boundAt: row.boundAt?.toISOString() ?? null,
  pinLocked: row.pinLockedAt !== null,
  biometricEnabled: row.biometricEnabled,
});

export const BIOMETRIC_DISABLED = { BiometricPublicKey: null, BiometricChallengeVersion: sql`gen_random_uuid()` } as const;
export const NEXT_SESSION_VERSION = sql`${UserDevices.SessionVersion} + 1`;
export const UNBOUND = { PublicKey: null, RecoveryPublicKey: null, BoundAt: null, LastNonce: null, SessionVersion: NEXT_SESSION_VERSION, ...BIOMETRIC_DISABLED } as const;

const boundDevice = and(eq(UserDevices.IsRevoked, false), isNotNull(UserDevices.BoundAt));

const parseId = (id: string): UserDeviceId => {
  if (!/^\d{1,18}$/.test(id)) throw userDeviceNotFound();
  return BigInt(id);
};

@Injectable()
export class UserDevicesService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly realtime: RealtimeGateway,
  ) {}

  async register(executor: DrizzleExecutor, userId: UserId, device: MobileDeviceDto): Promise<RegisteredDevice> {
    const installationId = device.installationId.toLowerCase();
    const row = firstRow(await executor
      .insert(UserDevices)
      .values({
        UserId: userId,
        InstallationId: installationId,
        Platform: device.platform,
        DeviceName: device.deviceName ?? null,
        IsRevoked: false,
        LastSeenAt: sql`now()`,
      })
      .onConflictDoUpdate({
        target: [UserDevices.UserId, UserDevices.InstallationId],
        set: {
          Platform: device.platform,
          IsRevoked: false,
          LastSeenAt: sql`now()`,
          ...(device.deviceName !== undefined ? { DeviceName: device.deviceName } : {}),
        },
      })
      .returning({ id: UserDevices.Id, installationId: UserDevices.InstallationId }));
    return row;
  }

  async revokePushTokensOfDevice(executor: DrizzleExecutor, userDeviceId: UserDeviceId): Promise<number> {
    const rows = await executor
      .update(PushTokens)
      .set({ IsRevoked: true })
      .where(and(eq(PushTokens.UserDeviceId, userDeviceId), eq(PushTokens.IsRevoked, false)))
      .returning({ id: PushTokens.Id });
    return rows.length;
  }

  async list(userId: UserId): Promise<{ data: UserDeviceView[] }> {
    const rows = await this.db
      .select(deviceColumns)
      .from(UserDevices)
      .where(eq(UserDevices.UserId, userId))
      .orderBy(asc(UserDevices.Id));
    return { data: rows.map(toView) };
  }

  async listBound(userId: UserId): Promise<{ data: UserDeviceView[] }> {
    const rows = await this.db
      .select(deviceColumns)
      .from(UserDevices)
      .where(and(eq(UserDevices.UserId, userId), boundDevice))
      .orderBy(desc(UserDevices.BoundAt), desc(UserDevices.Id));
    return { data: rows.map(toView) };
  }

  async revokeBound(userId: UserId, deviceId: UserDeviceId, reason: string): Promise<RevokedDevice> {
    const result = await this.db.transaction(async (tx) => {
      const [locked] = await tx
        .select({ id: UserDevices.Id })
        .from(UserDevices)
        .where(and(eq(UserDevices.Id, deviceId), eq(UserDevices.UserId, userId), boundDevice))
        .for('update');
      return locked ? this.revokeInTx(tx, userId, deviceId) : null;
    });
    if (!result) throw userDeviceNotFound();
    this.disconnect(deviceId, reason);
    return result;
  }

  async update(userId: UserId, id: string, dto: UpdateUserDeviceDto): Promise<UserDeviceView> {
    const deviceId = parseId(id);
    const set = {
      ...(dto.deviceName !== undefined ? { DeviceName: dto.deviceName || null } : {}),
      ...(dto.pushEnabled !== undefined ? { PushEnabled: dto.pushEnabled } : {}),
    };
    const where = and(eq(UserDevices.Id, deviceId), eq(UserDevices.UserId, userId));
    const [row] = Object.keys(set).length
      ? await this.db.update(UserDevices).set(set).where(where).returning(deviceColumns)
      : await this.db.select(deviceColumns).from(UserDevices).where(where);
    if (!row) throw userDeviceNotFound();
    if (Object.keys(set).length > 0) emitUsersChanged(this.realtime);
    return toView(row);
  }

  async revoke(userId: UserId, id: string): Promise<RevokedDevice> {
    const deviceId = parseId(id);
    const result = await this.db.transaction((tx) => this.revokeInTx(tx, userId, deviceId));
    if (!result) throw userDeviceNotFound();
    this.disconnect(deviceId, REVOKE_REASON.DEVICE);
    return result;
  }

  async revokeInTx(executor: DrizzleExecutor, userId: UserId, deviceId: UserDeviceId): Promise<RevokedDevice | null> {
    const [device] = await executor
      .update(UserDevices)
      .set({ IsRevoked: true, ...UNBOUND })
      .where(and(eq(UserDevices.Id, deviceId), eq(UserDevices.UserId, userId)))
      .returning({ id: UserDevices.Id });
    if (!device) return null;
    return {
      id: device.id.toString(),
      revoked: true,
      revokedSessions: await this.revokeSessionsInTx(executor, deviceId),
      revokedPushTokens: await this.revokePushTokensOfDevice(executor, deviceId),
    };
  }

  async revokeSessionsInTx(executor: DrizzleExecutor, deviceId: UserDeviceId): Promise<number> {
    const sessions = await executor
      .update(RefreshTokens)
      .set({ RevokedAt: new Date() })
      .where(and(eq(RefreshTokens.UserDeviceId, deviceId), isNull(RefreshTokens.RevokedAt)))
      .returning({ id: RefreshTokens.Id });
    return sessions.length;
  }

  disconnect(userDeviceId: UserDeviceId, reason: string, code?: 'pin-locked' | 'device-rebound'): void {
    this.realtime.revokeDeviceSessions(userDeviceId, { scope: 'device', userDeviceId: userDeviceId.toString(), reason, ...(code ? { code } : {}) });
    emitUsersChanged(this.realtime);
  }
}
