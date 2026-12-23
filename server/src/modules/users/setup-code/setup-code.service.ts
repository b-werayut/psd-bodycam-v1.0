import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { AuditWriterService } from '../../../common/audit/audit-writer.service';
import { hashPassword, verifyPassword } from '../../../common/auth/password';
import { normalizeUsername } from '../../../common/auth/username';
import type { RoleCode } from '../../../common/auth/permission-catalog';
import { AppException } from '../../../common/errors/app-exception';
import { DRIZZLE } from '../../../db/db.constants';
import type { DrizzleDB, DrizzleExecutor } from '../../../db/db.types';
import { Roles, Users } from '../../../db/schema';
import { TokensService } from '../../auth/tokens.service';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { emitUsersChanged } from '../user-events';
import {
  REVOKE_REASON,
  SESSION_REVOCATION_NOTIFIER,
  type SessionRevocationNotifier,
} from '../session-revocation.notifier';
import type { SetupPasswordDto } from './dto/setup-password.dto';
import {
  formatSetupCode,
  generateSetupCode,
  normalizeSetupCode,
  SETUP_CODE_MAX_ATTEMPTS,
  SETUP_CODE_TTL_MS,
  setupCodeApplies,
} from './setup-code';
import type { UserId } from '../../../db/ids';

export type IssuedSetupCode = { setupCode: string; setupCodeExpiresAt: string };

export const NO_SETUP_CODE = {
  SetupCodeHash: null,
  SetupCodeExpiresAt: null,
  SetupCodeAttempts: 0,
  SetupCodeRequestedAt: null,
} as const;

type FailureReason = 'unknown-user' | 'not-applicable' | 'no-code' | 'expired' | 'wrong-code' | 'wrong-code-cleared';

type Candidate = {
  Id: UserId;
  RoleCode: RoleCode;
  SetupCodeHash: string | null;
  SetupCodeExpiresAt: Date | null;
  SetupCodeAttempts: number;
};

type Outcome = { user: Candidate | undefined; failure: FailureReason | null };

const setupCodeInvalid = () =>
  new AppException(400, 'SETUP_CODE_INVALID', 'ชื่อผู้ใช้หรือรหัสตั้งค่าไม่ถูกต้อง หรือรหัสหมดอายุแล้ว');

type UsableCandidate = Candidate & { SetupCodeHash: string };

function usableCandidate(user: Candidate | undefined, now: Date): UsableCandidate | FailureReason {
  if (!user) return 'unknown-user';
  if (!setupCodeApplies(user.RoleCode)) return 'not-applicable';
  const hash = user.SetupCodeHash;
  const expiresAt = user.SetupCodeExpiresAt;
  if (!hash || !expiresAt) return 'no-code';
  if (expiresAt.getTime() <= now.getTime()) return 'expired';
  return { ...user, SetupCodeHash: hash };
}

@Injectable()
export class SetupCodeService {
  private timingHash: Promise<string> | null = null;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly tokens: TokensService,
    private readonly audit: AuditWriterService,
    @Inject(SESSION_REVOCATION_NOTIFIER) private readonly notifier: SessionRevocationNotifier,
    private readonly realtime: RealtimeGateway,
  ) {}

  async issue(executor: DrizzleExecutor, userId: UserId): Promise<IssuedSetupCode> {
    const raw = generateSetupCode();
    const expiresAt = new Date(Date.now() + SETUP_CODE_TTL_MS);
    await executor
      .update(Users)
      .set({
        SetupCodeHash: await hashPassword(raw),
        SetupCodeExpiresAt: expiresAt,
        SetupCodeAttempts: 0,
        SetupCodeRequestedAt: null,
      })
      .where(eq(Users.Id, userId));
    return { setupCode: formatSetupCode(raw), setupCodeExpiresAt: expiresAt.toISOString() };
  }

  async setPassword(dto: SetupPasswordDto): Promise<void> {
    const username = normalizeUsername(dto.username);
    const code = normalizeSetupCode(dto.setupCode);
    const { user, failure } = await this.db.transaction((tx) => this.consume(tx, username, code, dto.newPassword));
    if (user && (failure === null || failure === 'wrong-code-cleared')) emitUsersChanged(this.realtime);

    this.audit.write({
      action: 'SETUP_PASSWORD',
      result: failure ? 2 : 1,
      resourceType: 'Users',
      resourceId: user?.Id ?? null,
      userId: user?.Id ?? null,
      actorUsername: username,
      actorRole: user?.RoleCode ?? null,
      changes: failure ? { reason: failure } : null,
    });
    if (failure || !user) throw setupCodeInvalid();
    this.notifier.notify(user.Id, { scope: 'account', reason: REVOKE_REASON.SETUP_PASSWORD, code: 'password-setup' });
  }

  private async consume(tx: DrizzleExecutor, username: string, code: string, newPassword: string): Promise<Outcome> {
    const [user] = await tx
      .select({
        Id: Users.Id,
        RoleCode: Roles.Code,
        SetupCodeHash: Users.SetupCodeHash,
        SetupCodeExpiresAt: Users.SetupCodeExpiresAt,
        SetupCodeAttempts: Users.SetupCodeAttempts,
      })
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(and(sql`lower(${Users.Username}) = ${username}`, eq(Users.IsDeleted, false)))
      .limit(1)
      .for('update', { of: Users });

    const usable = usableCandidate(user, new Date());
    if (typeof usable === 'string') {
      await verifyPassword(await this.dummyHash(), code);
      return { user, failure: usable };
    }

    if (!(await verifyPassword(usable.SetupCodeHash, code))) {
      const attempts = usable.SetupCodeAttempts + 1;
      const cleared = attempts >= SETUP_CODE_MAX_ATTEMPTS;
      await tx
        .update(Users)
        .set(cleared ? NO_SETUP_CODE : { SetupCodeAttempts: attempts })
        .where(eq(Users.Id, usable.Id));
      return { user, failure: cleared ? 'wrong-code-cleared' : 'wrong-code' };
    }

    await tx
      .update(Users)
      .set({
        ...NO_SETUP_CODE,
        PasswordHash: await hashPassword(newPassword),
        FailedLoginCount: 0,
        LockedUntil: null,
        UpdatedAt: new Date(),
      })
      .where(eq(Users.Id, usable.Id));
    await this.tokens.revokeAllForUser(usable.Id, tx);
    return { user, failure: null };
  }

  private dummyHash(): Promise<string> {
    this.timingHash ??= hashPassword('timing-equalizer-not-a-real-setup-code');
    return this.timingHash;
  }
}
