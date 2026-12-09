import { Inject, Injectable, Logger } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, isNull, ne } from 'drizzle-orm';
import { AppException } from '../../common/errors/app-exception';
import { refreshTtlMs, resolveRefreshTtl } from '../../common/config/refresh-ttl';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB, DrizzleExecutor } from '../../db/db.types';
import { RefreshTokens, UserDevices } from '../../db/schema';
import { refreshTokenState } from './refresh-reuse';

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
    userId: bigint,
    executor: DrizzleExecutor = this.db,
    userDeviceId: bigint | null = null,
  ): Promise<string> {
    const raw = newRawToken();
    await executor.insert(RefreshTokens).values({
      UserId: userId,
      TokenHash: hashToken(raw),
      ExpiresAt: expiresAt(userDeviceId !== null),
      UserDeviceId: userDeviceId,
    });
    return raw;
  }

  async rotate(raw: string): Promise<{ userId: bigint; newRaw: string; userDeviceId: bigint | null }> {
    const outcome = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(RefreshTokens)
        .where(eq(RefreshTokens.TokenHash, hashToken(raw)))
        .limit(1)
        .for('update');
      if (!row) return { kind: 'invalid' as const };

      const now = new Date();
      if (row.UserDeviceId !== null && (await this.deviceRevoked(tx, row.UserDeviceId))) {
        if (!row.RevokedAt) await tx.update(RefreshTokens).set({ RevokedAt: now }).where(eq(RefreshTokens.Id, row.Id));
        return { kind: 'deviceRevoked' as const };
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
      const [created] = await tx
        .insert(RefreshTokens)
        .values({
          UserId: row.UserId,
          TokenHash: hashToken(newRaw),
          ExpiresAt: expiresAt(row.UserDeviceId !== null),
          UserDeviceId: row.UserDeviceId,
        })
        .returning({ Id: RefreshTokens.Id });
      await tx
        .update(RefreshTokens)
        .set({ RevokedAt: now, ReplacedAt: now, ReplacedByTokenId: created.Id })
        .where(eq(RefreshTokens.Id, row.Id));
      if (row.UserDeviceId !== null) {
        await tx.update(UserDevices).set({ LastSeenAt: now }).where(eq(UserDevices.Id, row.UserDeviceId));
      }
      return { kind: 'rotated' as const, userId: row.UserId, newRaw, userDeviceId: row.UserDeviceId };
    });

    switch (outcome.kind) {
      case 'rotated':
        return { userId: outcome.userId, newRaw: outcome.newRaw, userDeviceId: outcome.userDeviceId };
      case 'deviceRevoked':
        throw deviceRevoked();
      case 'race':
        throw new AppException(401, 'REFRESH_RACE', 'session ถูกต่ออายุจากอีกแท็บพร้อมกัน ลองใหม่');
      case 'reuse':
        await this.revokeAllForUser(outcome.userId);
        this.logger.warn(`Refresh token reused by user ${outcome.userId}, revoking all of the user's sessions`);
        throw invalid('ตรวจพบการใช้ session ซ้ำ ระบบยกเลิกการเข้าสู่ระบบทั้งหมดของบัญชีนี้ ให้เข้าสู่ระบบใหม่');
      case 'invalid':
        throw invalid();
    }
  }

  async revoke(
    raw: string,
    executor: DrizzleExecutor = this.db,
  ): Promise<{ userId: bigint; userDeviceId: bigint | null } | null> {
    const [row] = await executor
      .update(RefreshTokens)
      .set({ RevokedAt: new Date() })
      .where(and(eq(RefreshTokens.TokenHash, hashToken(raw)), isNull(RefreshTokens.RevokedAt)))
      .returning({ userId: RefreshTokens.UserId, userDeviceId: RefreshTokens.UserDeviceId });
    return row ?? null;
  }

  private async deviceRevoked(executor: DrizzleExecutor, userDeviceId: bigint): Promise<boolean> {
    const [device] = await executor
      .select({ isRevoked: UserDevices.IsRevoked })
      .from(UserDevices)
      .where(eq(UserDevices.Id, userDeviceId));
    return !device || device.isRevoked;
  }

  async revokeAllForUser(userId: bigint, executor: DrizzleExecutor = this.db, keepRaw?: string): Promise<number> {
    const rows = await executor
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
    return rows.length;
  }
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
