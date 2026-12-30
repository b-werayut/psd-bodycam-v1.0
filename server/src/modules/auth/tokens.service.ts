import { Inject, Injectable, Logger } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, isNotNull, isNull, ne, type SQL } from 'drizzle-orm';
import { devicePinLocked, deviceSessionRevoked, deviceSessionState } from '../../common/auth/device-session';
import { ssoSessionActive } from '../../common/auth/sso-session';
import { AppException } from '../../common/errors/app-exception';
import { refreshTtlMs, resolveRefreshTtl } from '../../common/config/refresh-ttl';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB, DrizzleExecutor, DrizzleTx } from '../../db/db.types';
import { RefreshTokens, UserDevices, Users } from '../../db/schema';
import { endWebStreams, type StreamSessionRow } from '../streaming/stream-session';
import { refreshTokenState } from './refresh-reuse';
import { firstRow } from '../../common/validation/present';
import type { UserDeviceId, UserId } from '../../db/ids';

export const deviceRevoked = () => new AppException(401, 'DEVICE_REVOKED', 'เครื่องนี้ถูกเพิกถอนแล้ว กรุณาเข้าสู่ระบบใหม่');
const invalid = (message = 'session หมดอายุหรือถูกยกเลิก ให้เข้าสู่ระบบใหม่') =>
  new AppException(401, 'REFRESH_INVALID', message);

@Injectable()
export class TokensService {
  private readonly logger = new Logger(TokensService.name);

  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {
    for (const warning of resolveRefreshTtl(process.env).warnings) this.logger.warn(warning);
  }

  async issueRefreshToken(
    userId: UserId,
    executor: DrizzleExecutor = this.db,
    userDeviceId: UserDeviceId | null = null,
    ssoVersion: number | null = null,
    deviceSessionVersion: number | null = null,
  ): Promise<string> {
    const raw = newRawToken();
    const values = {
      UserId: userId,
      TokenHash: hashToken(raw),
      ExpiresAt: expiresAt(userDeviceId !== null),
      UserDeviceId: userDeviceId,
      DeviceSessionVersion: deviceSessionVersion,
      SsoVersion: ssoVersion,
    };
    if (ssoVersion === null) {
      await executor.insert(RefreshTokens).values(values);
    } else {
      await executor.transaction(async (tx) => {
        if (!(await ssoSessionActive(tx, userId, ssoVersion))) throw invalid();
        await tx.insert(RefreshTokens).values(values);
      });
    }
    return raw;
  }

  async rotate(raw: string): Promise<{ userId: UserId; newRaw: string; userDeviceId: UserDeviceId | null; ssoVersion: number | null; deviceSessionVersion: number | null }> {
    const outcome = await this.db.transaction(async (tx) => {
      const [candidate] = await tx.select({ Id: RefreshTokens.Id, UserId: RefreshTokens.UserId, SsoVersion: RefreshTokens.SsoVersion, UserDeviceId: RefreshTokens.UserDeviceId })
        .from(RefreshTokens).where(eq(RefreshTokens.TokenHash, hashToken(raw))).limit(1);
      if (!candidate || !(await ssoSessionActive(tx, candidate.UserId, candidate.SsoVersion))) {
        return { kind: 'invalid' as const };
      }
      await tx.select({ id: Users.Id }).from(Users).where(eq(Users.Id, candidate.UserId)).for('share');
      const device = candidate.UserDeviceId != null
        ? await deviceSessionState(tx, candidate.UserId, candidate.UserDeviceId, undefined, true)
        : null;
      const [row] = await tx
        .select()
        .from(RefreshTokens)
        .where(eq(RefreshTokens.Id, candidate.Id))
        .limit(1)
        .for('update');
      if (!row) return { kind: 'invalid' as const };

      const now = new Date();
      if (device && device.kind !== 'active') {
        if (!row.RevokedAt) await tx.update(RefreshTokens).set({ RevokedAt: now }).where(eq(RefreshTokens.Id, row.Id));
        return { kind: device.kind === 'locked' ? 'deviceLocked' as const : 'deviceRevoked' as const };
      }
      if (device?.kind === 'active' && (row.DeviceSessionVersion ?? 0) !== device.version) {
        if (!row.RevokedAt) await tx.update(RefreshTokens).set({ RevokedAt: now }).where(eq(RefreshTokens.Id, row.Id));
        return { kind: 'deviceSessionRevoked' as const };
      }
      switch (refreshTokenState(row, now)) {
        case 'race':
          return { kind: 'race' as const };
        case 'reuse':
          return { kind: 'reuse' as const, userId: row.UserId };
        case 'ended':
          return { kind: 'invalid' as const };
        case 'live':
          break;
      }
      if (row.ExpiresAt.getTime() <= now.getTime()) return { kind: 'invalid' as const };

      const newRaw = newRawToken();
      const created = firstRow(await tx
        .insert(RefreshTokens)
        .values({
          UserId: row.UserId,
          TokenHash: hashToken(newRaw),
          ExpiresAt: expiresAt(row.UserDeviceId !== null),
          UserDeviceId: row.UserDeviceId,
          DeviceSessionVersion: row.DeviceSessionVersion,
          SsoVersion: row.SsoVersion,
        })
        .returning({ Id: RefreshTokens.Id }));
      await tx
        .update(RefreshTokens)
        .set({ RevokedAt: now, ReplacedAt: now, ReplacedByTokenId: created.Id })
        .where(eq(RefreshTokens.Id, row.Id));
      if (row.UserDeviceId !== null) {
        await tx.update(UserDevices).set({ LastSeenAt: now }).where(eq(UserDevices.Id, row.UserDeviceId));
      }
      return { kind: 'rotated' as const, userId: row.UserId, newRaw, userDeviceId: row.UserDeviceId, ssoVersion: row.SsoVersion, deviceSessionVersion: device?.kind === 'active' ? device.version : null };
    });

    switch (outcome.kind) {
      case 'rotated':
        return { userId: outcome.userId, newRaw: outcome.newRaw, userDeviceId: outcome.userDeviceId, ssoVersion: outcome.ssoVersion, deviceSessionVersion: outcome.deviceSessionVersion };
      case 'deviceLocked':
        throw devicePinLocked();
      case 'deviceSessionRevoked':
        throw deviceSessionRevoked();
      case 'deviceRevoked':
        throw deviceRevoked();
      case 'race':
        throw new AppException(401, 'REFRESH_RACE', 'session ถูกต่ออายุจากอีกแท็บพร้อมกัน ลองใหม่');
      case 'reuse':
        await this.db.transaction((tx) => this.revokeAllForUser(outcome.userId, tx));
        this.logger.warn(`Refresh token reused by user ${outcome.userId}, revoking all of the user's sessions`);
        throw invalid('ตรวจพบการใช้ session ซ้ำ ระบบยกเลิกการเข้าสู่ระบบทั้งหมดของบัญชีนี้ ให้เข้าสู่ระบบใหม่');
      case 'invalid':
        throw invalid();
    }
  }

  async ownerOf(raw: string): Promise<UserId | null> {
    const [row] = await this.db
      .select({ userId: RefreshTokens.UserId })
      .from(RefreshTokens)
      .where(eq(RefreshTokens.TokenHash, hashToken(raw)));
    return row?.userId ?? null;
  }

  async endSession(raw: string, tx: DrizzleTx): Promise<{ userId: UserId; userDeviceId: UserDeviceId | null } | null> {
    let token = await lockToken(tx, eq(RefreshTokens.TokenHash, hashToken(raw)));
    while (token && token.replacedBy !== null) token = await lockToken(tx, eq(RefreshTokens.Id, token.replacedBy));
    if (!token || token.revokedAt) return null;
    await tx.update(RefreshTokens).set({ RevokedAt: new Date() }).where(eq(RefreshTokens.Id, token.id));
    return { userId: token.userId, userDeviceId: token.userDeviceId };
  }

  async revokeAllForUser(userId: UserId, tx: DrizzleTx, keepRaw?: string): Promise<number> {
    await tx.select({ id: Users.Id }).from(Users).where(eq(Users.Id, userId)).for('no key update');
    const rows = await tx
      .update(RefreshTokens)
      .set({ RevokedAt: new Date() })
      .where(
        and(
          eq(RefreshTokens.UserId, userId),
          isNull(RefreshTokens.RevokedAt),
          keepRaw ? ne(RefreshTokens.TokenHash, hashToken(keepRaw)) : undefined,
        ),
      )
      .returning({ Id: RefreshTokens.Id });
    await endWebStreams(tx, userId);
    return rows.length;
  }

  async revokeSsoForUser(userId: UserId, executor: DrizzleExecutor): Promise<StreamSessionRow[]> {
    await executor.update(RefreshTokens).set({ RevokedAt: new Date() })
      .where(and(eq(RefreshTokens.UserId, userId), isNotNull(RefreshTokens.SsoVersion), isNull(RefreshTokens.RevokedAt)));
    return endWebStreams(executor, userId);
  }
}

async function lockToken(tx: DrizzleTx, which: SQL) {
  const [token] = await tx
    .select({
      id: RefreshTokens.Id,
      userId: RefreshTokens.UserId,
      userDeviceId: RefreshTokens.UserDeviceId,
      revokedAt: RefreshTokens.RevokedAt,
      replacedBy: RefreshTokens.ReplacedByTokenId,
    })
    .from(RefreshTokens)
    .where(which)
    .for('update');
  return token;
}

function newRawToken(): string {
  return randomBytes(32).toString('base64url');
}

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

function expiresAt(registeredDevice: boolean): Date {
  return new Date(Date.now() + refreshTtlMs(process.env, registeredDevice));
}
