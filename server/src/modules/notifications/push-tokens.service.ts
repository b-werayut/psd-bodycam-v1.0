import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { AppException } from '../../common/errors/app-exception';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { PushTokens, UserDevices } from '../../db/schema';
import type { PushTokenListDto, RegisteredPushTokenDto } from './dto/notification.dto';
import type { RegisterPushTokenDto } from './dto/register-push-token.dto';
import { firstRow } from '../../common/validation/present';
import type { UserId } from '../../db/ids';

const TOKEN_TAIL = 12;
const ID_PATTERN = /^\d{1,18}$/;

const deviceNotFound = () => new AppException(404, 'USER_DEVICE_NOT_FOUND', 'ไม่พบเครื่องนี้');
const tokenNotFound = () => new AppException(404, 'PUSH_TOKEN_NOT_FOUND', 'ไม่พบ push token นี้');

@Injectable()
export class PushTokensService {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  async register(userId: UserId, dto: RegisterPushTokenDto): Promise<RegisteredPushTokenDto> {
    const [device] = await this.db
      .select({ id: UserDevices.Id })
      .from(UserDevices)
      .where(
        and(
          eq(UserDevices.UserId, userId),
          eq(UserDevices.InstallationId, dto.installationId.toLowerCase()),
          eq(UserDevices.IsRevoked, false),
        ),
      );
    if (!device) throw deviceNotFound();

    const owner = { UserId: userId, UserDeviceId: device.id, Platform: dto.platform, IsRevoked: false, FailureCount: 0 };
    const row = firstRow(await this.db
      .insert(PushTokens)
      .values({ Token: dto.token, ...owner })
      .onConflictDoUpdate({ target: PushTokens.Token, set: owner })
      .returning({ id: PushTokens.Id, createdAt: PushTokens.CreatedAt }));
    return { id: String(row.id), platform: dto.platform, userDeviceId: String(device.id), createdAt: row.createdAt.toISOString() };
  }

  async list(userId: UserId): Promise<PushTokenListDto> {
    const rows = await this.db
      .select({
        id: PushTokens.Id,
        token: PushTokens.Token,
        platform: PushTokens.Platform,
        userDeviceId: PushTokens.UserDeviceId,
        isRevoked: PushTokens.IsRevoked,
        lastUsedAt: PushTokens.LastUsedAt,
        createdAt: PushTokens.CreatedAt,
      })
      .from(PushTokens)
      .where(eq(PushTokens.UserId, userId))
      .orderBy(asc(PushTokens.Id));
    return {
      data: rows.map((r) => ({
        id: String(r.id),
        tokenTail: r.token.slice(-TOKEN_TAIL),
        platform: r.platform,
        userDeviceId: r.userDeviceId !== null ? String(r.userDeviceId) : null,
        isRevoked: r.isRevoked,
        lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  async revoke(userId: UserId, id: string): Promise<void> {
    if (!ID_PATTERN.test(id)) throw tokenNotFound();
    const rows = await this.db
      .update(PushTokens)
      .set({ IsRevoked: true })
      .where(and(eq(PushTokens.Id, BigInt(id)), eq(PushTokens.UserId, userId)))
      .returning({ id: PushTokens.Id });
    if (!rows.length) throw tokenNotFound();
  }
}
