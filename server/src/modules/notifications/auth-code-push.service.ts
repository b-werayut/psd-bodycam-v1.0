import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import { PUSH_PROVIDER, type PushMessage, type PushProvider, type PushResult } from '../../common/push/push-provider.interface';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB, DrizzleExecutor } from '../../db/db.types';
import { AuthCodeRequests, PushTokens, UserDevices } from '../../db/schema';
import { AUTH_CODE_PURPOSE, AUTH_CODE_STATUS, openAuthCode } from '../auth/device-binding/auth-code';
import { ACTIVATION_CODE_TTL_MS, PASSWORD_RESET_CODE_TTL_MS } from '../auth/device-binding/limits';
import { streamUrlKey } from '../streaming/url-seal';
import { PUSH_MAX_ATTEMPTS, type PushOutcome } from './notification-push.service';
import { PUSH_STATUS } from './notification-types';
import type { AuthCodeRequestId, PushTokenId, UserId } from '../../db/ids';
import { errorMessage } from '../../common/errors/describe-error';

type ClaimedCode = {
  id: AuthCodeRequestId;
  userId: UserId;
  purpose: number;
  pushToken: string | null;
  sealed: string | null;
  expiresAt: Date | null;
  attempts: number;
};

type Target = { id: PushTokenId | null; token: string };

const MINUTE_MS = 60_000;

@Injectable()
export class AuthCodePushService {
  private readonly logger = new Logger(AuthCodePushService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    @Inject(PUSH_PROVIDER) private readonly provider: PushProvider,
  ) {}

  deliver(requestId: AuthCodeRequestId, now: Date = new Date()): Promise<PushOutcome> {
    return this.db.transaction(async (tx) => {
      const row = await this.claim(tx, requestId);
      if (!row) return 'gone';
      const code = row.sealed && row.expiresAt && row.expiresAt > now ? openAuthCode(row.sealed, streamUrlKey()) : null;
      if (!code) {
        await this.finish(tx, row.id, PUSH_STATUS.FAILED, row.attempts);
        return 'failed';
      }

      const targets = await this.targets(tx, row);
      if (targets.length === 0) {
        await this.finish(tx, row.id, PUSH_STATUS.SKIPPED, row.attempts);
        return 'skipped';
      }

      const result = await this.send(targets, messageOf(row, code));
      return this.record(tx, row, targets, result, now);
    });
  }

  private async claim(tx: DrizzleExecutor, id: AuthCodeRequestId): Promise<ClaimedCode | undefined> {
    const [row] = await tx
      .select({
        id: AuthCodeRequests.Id,
        userId: AuthCodeRequests.UserId,
        purpose: AuthCodeRequests.Purpose,
        pushToken: AuthCodeRequests.PushToken,
        sealed: AuthCodeRequests.CodeSealed,
        expiresAt: AuthCodeRequests.CodeExpiresAt,
        attempts: AuthCodeRequests.PushAttempts,
      })
      .from(AuthCodeRequests)
      .where(
        and(
          eq(AuthCodeRequests.Id, id),
          eq(AuthCodeRequests.PushStatus, PUSH_STATUS.PENDING),
          eq(AuthCodeRequests.Status, AUTH_CODE_STATUS.CODE_SENT),
        ),
      )
      .for('update', { skipLocked: true });
    return row;
  }

  private async targets(tx: DrizzleExecutor, row: ClaimedCode): Promise<Target[]> {
    if (row.purpose === AUTH_CODE_PURPOSE.ACTIVATION) return row.pushToken ? [{ id: null, token: row.pushToken }] : [];
    return tx
      .select({ id: PushTokens.Id, token: PushTokens.Token })
      .from(PushTokens)
      .innerJoin(UserDevices, eq(UserDevices.Id, PushTokens.UserDeviceId))
      .where(
        and(
          eq(PushTokens.UserId, row.userId),
          eq(PushTokens.IsRevoked, false),
          eq(UserDevices.UserId, row.userId),
          eq(UserDevices.IsRevoked, false),
          isNotNull(UserDevices.BoundAt),
        ),
      )
      .orderBy(asc(PushTokens.Id));
  }

  private async send(targets: Target[], message: PushMessage): Promise<PushResult> {
    try {
      return await this.provider.send(
        targets.map((t) => t.token),
        message,
      );
    } catch (err) {
      this.logger.warn(`Push provider failed for ${targets.length} token(s): ${errorMessage(err)}`);
      return { sent: 0, failed: targets.length, invalidTokens: [] };
    }
  }

  private async record(
    tx: DrizzleExecutor,
    row: ClaimedCode,
    targets: Target[],
    result: PushResult,
    now: Date,
  ): Promise<PushOutcome> {
    const invalid = new Set(result.invalidTokens);
    const invalidIds = targets.flatMap((t) => (t.id !== null && invalid.has(t.token) ? [t.id] : []));
    const remaining = targets.filter((t) => !invalid.has(t.token));
    if (invalidIds.length > 0) {
      await tx.update(PushTokens).set({ IsRevoked: true }).where(inArray(PushTokens.Id, invalidIds));
    }
    const remainingIds = remaining.flatMap((t) => (t.id !== null ? [t.id] : []));
    if (result.sent > 0 && remainingIds.length > 0) {
      await tx.update(PushTokens).set({ LastUsedAt: now, FailureCount: 0 }).where(inArray(PushTokens.Id, remainingIds));
    }

    const attempts = row.attempts + 1;
    if (result.sent > 0) {
      await this.finish(tx, row.id, PUSH_STATUS.SENT, attempts);
      return 'sent';
    }
    if (remaining.length === 0 || attempts >= PUSH_MAX_ATTEMPTS) {
      await this.finish(tx, row.id, PUSH_STATUS.FAILED, attempts);
      return 'failed';
    }
    await tx.update(AuthCodeRequests).set({ PushAttempts: attempts }).where(eq(AuthCodeRequests.Id, row.id));
    return 'retry';
  }

  private async finish(tx: DrizzleExecutor, id: AuthCodeRequestId, status: number, attempts: number): Promise<void> {
    await tx
      .update(AuthCodeRequests)
      .set({ PushStatus: status, PushAttempts: attempts, CodeSealed: null })
      .where(eq(AuthCodeRequests.Id, id));
  }
}

function messageOf(row: ClaimedCode, code: string): PushMessage {
  const activation = row.purpose === AUTH_CODE_PURPOSE.ACTIVATION;
  const minutes = (activation ? ACTIVATION_CODE_TTL_MS : PASSWORD_RESET_CODE_TTL_MS) / MINUTE_MS;
  return {
    title: 'รหัสยืนยัน',
    body: `รหัสยืนยัน ${code} ใช้ได้ ${minutes} นาที อย่าบอกรหัสนี้กับผู้อื่น`,
    data: { type: 'auth-code', purpose: activation ? 'activation' : 'password-reset', requestId: String(row.id) },
    devCode: code,
  };
}
