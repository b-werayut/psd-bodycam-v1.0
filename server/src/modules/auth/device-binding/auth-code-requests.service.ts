import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import { hashPassword, verifyPassword } from '../../../common/auth/password';
import { AppException } from '../../../common/errors/app-exception';
import {
  authCodePushJobId,
  ENQUEUE_LIMIT_MS,
  NOTIFICATION_PUSH,
  type NotificationPushJob,
} from '../../../common/queue/queue.constants';
import { NOTIFICATION_PUSH_QUEUE } from '../../../common/queue/queue.module';
import { withinTime } from '../../../common/time-limit';
import type { DrizzleTx } from '../../../db/db.types';
import { AuthCodeRequests, Users } from '../../../db/schema';
import { PUSH_STATUS } from '../../notifications/notification-types';
import { streamUrlKey } from '../../streaming/url-seal';
import { AUTH_CODE_STATUS, generateAuthCode, sealAuthCode, type AuthCodePurpose } from './auth-code';
import { AUTH_CODE_MAX_ATTEMPTS, AUTH_CODE_REQUESTS_PER_HOUR } from './limits';
import { errorMessage } from '../../../common/errors/describe-error';
import { firstRow } from '../../../common/validation/present';
import type { AuthCodeRequestId, UserId } from '../../../db/ids';

export const codeInvalid = () => new AppException(400, 'CODE_INVALID', 'รหัสยืนยันไม่ถูกต้อง');
export const codeExpired = () => new AppException(410, 'CODE_EXPIRED', 'รหัสยืนยันหมดอายุ ขอรหัสใหม่อีกครั้ง');
const codeRateLimited = () => new AppException(429, 'CODE_RATE_LIMITED', 'ขอรหัสบ่อยเกินไป ลองใหม่ในอีก 1 ชั่วโมง');

export type OpenCodeRequest = {
  userId: UserId;
  purpose: AuthCodePurpose;
  installationId: string;
  platform?: number;
  deviceName?: string | null;
  pushToken?: string | null;
  requestTtlMs?: number;
  decided?: { by: UserId | null; at: Date };
} & (
  | { status: typeof AUTH_CODE_STATUS.PENDING_APPROVAL }
  | { status: typeof AUTH_CODE_STATUS.CODE_SENT; codeTtlMs: number }
);

export type VerifyCode = { requestId: AuthCodeRequestId; installationId: string; code: string; purpose: AuthCodePurpose };

export type CodeVerdict =
  | { ok: true; userId: UserId; platform: number | null; deviceName: string | null }
  | { ok: false; error: AppException };

type IssuedCode = { CodeHash: string; CodeSealed: string; CodeExpiresAt: ReturnType<typeof sql>; CodeAttempts: number };

const OPEN_STATUSES = [AUTH_CODE_STATUS.PENDING_APPROVAL, AUTH_CODE_STATUS.CODE_SENT];

const fromNow = (ms: number) => sql`now() + ${`${ms} milliseconds`}::interval`;

const sameInstallation = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

@Injectable()
export class AuthCodeRequestsService {
  private readonly logger = new Logger(AuthCodeRequestsService.name);

  constructor(@Optional() @Inject(NOTIFICATION_PUSH_QUEUE) private readonly pushQueue: Queue<NotificationPushJob> | null) {}

  async open(tx: DrizzleTx, i: OpenCodeRequest): Promise<{ id: AuthCodeRequestId }> {
    const issued = i.status === AUTH_CODE_STATUS.CODE_SENT ? await this.newCode(i.codeTtlMs) : null;
    await tx.select({ id: Users.Id }).from(Users).where(eq(Users.Id, i.userId)).for('update');
    const { recent } = firstRow(await tx
      .select({ recent: sql<number>`count(*)::int` })
      .from(AuthCodeRequests)
      .where(and(eq(AuthCodeRequests.UserId, i.userId), gt(AuthCodeRequests.CreatedAt, sql`now() - interval '1 hour'`))));
    if (recent >= AUTH_CODE_REQUESTS_PER_HOUR) throw codeRateLimited();

    await tx
      .update(AuthCodeRequests)
      .set({ Status: AUTH_CODE_STATUS.SUPERSEDED, CodeSealed: null })
      .where(
        and(
          eq(AuthCodeRequests.UserId, i.userId),
          eq(AuthCodeRequests.Purpose, i.purpose),
          inArray(AuthCodeRequests.Status, OPEN_STATUSES),
        ),
      );
    const row = firstRow(await tx
      .insert(AuthCodeRequests)
      .values({
        UserId: i.userId,
        Purpose: i.purpose,
        Status: i.status,
        InstallationId: i.installationId.toLowerCase(),
        Platform: i.platform ?? null,
        DeviceName: i.deviceName ?? null,
        PushToken: i.pushToken ?? null,
        RequestExpiresAt: i.requestTtlMs ? fromNow(i.requestTtlMs) : null,
        ...(i.decided ? { DecidedBy: i.decided.by, DecidedAt: i.decided.at } : {}),
        ...(issued ?? {}),
      })
      .returning({ id: AuthCodeRequests.Id }));
    return { id: row.id };
  }

  async issueCode(tx: DrizzleTx, requestId: AuthCodeRequestId, ttlMs: number): Promise<void> {
    const issued = await this.newCode(ttlMs);
    await tx
      .update(AuthCodeRequests)
      .set({ Status: AUTH_CODE_STATUS.CODE_SENT, ...issued, PushStatus: PUSH_STATUS.PENDING, PushAttempts: 0 })
      .where(eq(AuthCodeRequests.Id, requestId));
  }

  async enqueueAfterCommit(requestId: AuthCodeRequestId): Promise<void> {
    const job = { authCodeRequestId: String(requestId) };
    const options = { jobId: authCodePushJobId(requestId) };
    try {
      if (this.pushQueue) await withinTime(ENQUEUE_LIMIT_MS, this.pushQueue.add(NOTIFICATION_PUSH, job, options));
    } catch (err) {
      this.logger.warn(`Failed to queue push for code request ${requestId}, the sweep will send it: ${errorMessage(err)}`);
    }
  }

  async lockOwner(tx: DrizzleTx, requestId: AuthCodeRequestId): Promise<void> {
    const owner = tx.select({ id: AuthCodeRequests.UserId }).from(AuthCodeRequests).where(eq(AuthCodeRequests.Id, requestId));
    await tx.select({ id: Users.Id }).from(Users).where(inArray(Users.Id, owner)).for('update');
  }

  async verify(tx: DrizzleTx, i: VerifyCode): Promise<CodeVerdict> {
    await this.lockOwner(tx, i.requestId);
    const [row] = await tx
      .select({
        id: AuthCodeRequests.Id,
        userId: AuthCodeRequests.UserId,
        installationId: AuthCodeRequests.InstallationId,
        status: AuthCodeRequests.Status,
        codeHash: AuthCodeRequests.CodeHash,
        attempts: AuthCodeRequests.CodeAttempts,
        platform: AuthCodeRequests.Platform,
        deviceName: AuthCodeRequests.DeviceName,
        expired: sql<boolean>`coalesce(${AuthCodeRequests.CodeExpiresAt} <= now(), true)`,
      })
      .from(AuthCodeRequests)
      .where(and(eq(AuthCodeRequests.Id, i.requestId), eq(AuthCodeRequests.Purpose, i.purpose)))
      .for('update');
    if (!row || !sameInstallation(row.installationId, i.installationId)) return { ok: false, error: codeInvalid() };
    if (row.status === AUTH_CODE_STATUS.EXPIRED) return { ok: false, error: codeExpired() };
    if (row.status !== AUTH_CODE_STATUS.CODE_SENT || row.codeHash === null) return { ok: false, error: codeInvalid() };
    if (row.expired) {
      await this.expire(tx, row.id, row.attempts);
      return { ok: false, error: codeExpired() };
    }
    if (!(await verifyPassword(row.codeHash, i.code))) {
      const attempts = row.attempts + 1;
      if (attempts >= AUTH_CODE_MAX_ATTEMPTS) {
        await this.expire(tx, row.id, attempts);
        return { ok: false, error: codeExpired() };
      }
      await tx.update(AuthCodeRequests).set({ CodeAttempts: attempts }).where(eq(AuthCodeRequests.Id, row.id));
      return { ok: false, error: codeInvalid() };
    }
    await tx
      .update(AuthCodeRequests)
      .set({ Status: AUTH_CODE_STATUS.USED, UsedAt: sql`now()`, CodeSealed: null })
      .where(eq(AuthCodeRequests.Id, row.id));
    return { ok: true, userId: row.userId, platform: row.platform, deviceName: row.deviceName };
  }

  private async newCode(ttlMs: number): Promise<IssuedCode> {
    const code = generateAuthCode();
    return {
      CodeHash: await hashPassword(code),
      CodeSealed: sealAuthCode(code, streamUrlKey()),
      CodeExpiresAt: fromNow(ttlMs),
      CodeAttempts: 0,
    };
  }

  private async expire(tx: DrizzleTx, id: AuthCodeRequestId, attempts: number): Promise<void> {
    await tx
      .update(AuthCodeRequests)
      .set({ Status: AUTH_CODE_STATUS.EXPIRED, CodeAttempts: attempts, CodeSealed: null })
      .where(eq(AuthCodeRequests.Id, id));
  }
}
