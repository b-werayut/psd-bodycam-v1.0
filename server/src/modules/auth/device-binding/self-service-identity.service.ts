import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { hashPassword } from '../../../common/auth/password';
import { AppException } from '../../../common/errors/app-exception';
import { DRIZZLE } from '../../../db/db.constants';
import type { DrizzleDB, DrizzleTx } from '../../../db/db.types';
import { Roles, Users } from '../../../db/schema';
import { AUTH_AUDIT, type AuthAudit } from '../auth.service';
import { USER_STATUS } from '../lockout';
import { SELF_SERVICE_MAX_FAILURES } from './limits';
import { phonesMatch } from './phone';
import type { UserId } from '../../../db/ids';

export type SelfServiceUser = {
  id: UserId;
  username: string;
  phone: string | null;
  pinHash: string | null;
  passwordHash: string | null;
  azureObjectId: string | null;
};

export type SelfServiceInput = { employeeCode: string; phone: string };

export type SelfServiceCandidate = SelfServiceUser & { pinHash: string };

export type SelfServiceSecret = (candidate: SelfServiceCandidate, tx: DrizzleTx) => Promise<boolean>;

export const selfServiceInvalid = () => new AppException(400, 'SELF_SERVICE_INVALID', 'ข้อมูลไม่ถูกต้อง');
const selfServiceLocked = () => new AppException(423, 'SELF_SERVICE_LOCKED', 'ติดต่อผู้ดูแลเพื่อปลดล็อก');

type Locked = SelfServiceUser & { failedCount: number; lockedAt: Date | null };

type Verdict = { user: SelfServiceUser } | { error: AppException };

@Injectable()
export class SelfServiceIdentityService {
  private timingHash: Promise<string> | null = null;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    @Inject(AUTH_AUDIT) private readonly audit: AuthAudit,
  ) {}

  async verify(input: SelfServiceInput, secret: SelfServiceSecret): Promise<SelfServiceUser> {
    const verdict = await this.db.transaction((tx) => this.check(tx, input, secret));
    if ('error' in verdict) throw verdict.error;
    return verdict.user;
  }

  private async check(tx: DrizzleTx, input: SelfServiceInput, secret: SelfServiceSecret): Promise<Verdict> {
    const user = await this.lockUser(tx, input.employeeCode);
    if (!user) {
      await secret(await this.timingCandidate(), tx);
      return { error: selfServiceInvalid() };
    }

    const phoneOk = phonesMatch(user.phone, input.phone);
    const secretOk = await secret(await this.secretView(user), tx);
    if (user.lockedAt) return { error: phoneOk ? selfServiceLocked() : selfServiceInvalid() };

    if (phoneOk && secretOk) {
      if (user.failedCount > 0) await tx.update(Users).set({ SelfServiceFailedCount: 0 }).where(eq(Users.Id, user.id));
      return { user: publicUser(user) };
    }

    const failedCount = user.failedCount + 1;
    const lock = failedCount >= SELF_SERVICE_MAX_FAILURES;
    await tx
      .update(Users)
      .set({ SelfServiceFailedCount: failedCount, ...(lock ? { SelfServiceLockedAt: sql`now()` } : {}) })
      .where(eq(Users.Id, user.id));
    const reason = phoneOk ? 'secret' : 'phone';
    this.audit({ action: 'SELF_SERVICE_FAILED', userId: user.id, username: user.username, result: 2, changes: { reason } });
    if (!lock) return { error: selfServiceInvalid() };
    this.audit({ action: 'SELF_SERVICE_LOCKED', userId: user.id, username: user.username, result: 2, changes: { failedCount } });
    return { error: phoneOk ? selfServiceLocked() : selfServiceInvalid() };
  }

  private async lockUser(tx: DrizzleTx, employeeCode: string): Promise<Locked | undefined> {
    const code = employeeCode.trim();
    if (!code) return undefined;
    const [row] = await tx
      .select({
        id: Users.Id,
        username: Users.Username,
        phone: Users.Phone,
        pinHash: Users.PinHash,
        passwordHash: Users.PasswordHash,
        azureObjectId: Users.AzureObjectId,
        failedCount: Users.SelfServiceFailedCount,
        lockedAt: Users.SelfServiceLockedAt,
      })
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(
        and(
          sql`lower(${Users.EmployeeCode}) = lower(${code})`,
          eq(Users.IsDeleted, false),
          eq(Users.Status, USER_STATUS.ACTIVE),
          eq(Roles.Code, 'TEAM_LEADER'),
        ),
      )
      .for('update', { of: Users });
    return row;
  }

  private async timingCandidate(): Promise<SelfServiceCandidate> {
    return { id: 0n, username: '', phone: null, pinHash: await this.dummyHash(), passwordHash: null, azureObjectId: null };
  }

  private async secretView(user: Locked): Promise<SelfServiceCandidate> {
    return { ...publicUser(user), pinHash: user.pinHash ?? (await this.dummyHash()) };
  }

  private dummyHash(): Promise<string> {
    this.timingHash ??= hashPassword('timing-equalizer-not-a-real-secret');
    return this.timingHash;
  }
}

function publicUser(user: Locked): SelfServiceUser {
  return {
    id: user.id,
    username: user.username,
    phone: user.phone,
    pinHash: user.pinHash,
    passwordHash: user.passwordHash,
    azureObjectId: user.azureObjectId,
  };
}
