import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { hashPassword, verifyPassword } from '../../../common/auth/password';
import { AppException } from '../../../common/errors/app-exception';
import { DRIZZLE } from '../../../db/db.constants';
import type { DrizzleDB } from '../../../db/db.types';
import { PushTokens, Roles, UserDevices, Users } from '../../../db/schema';
import { SecurityNotifier, type SecurityNotice } from '../../notifications/security-notifier';
import { AUTH_AUDIT, type AuthAudit } from '../auth.service';
import { USER_STATUS } from '../lockout';
import { AUTH_CODE_PURPOSE, AUTH_CODE_STATUS } from './auth-code';
import { AuthCodeRequestsService, codeInvalid } from './auth-code-requests.service';
import type { PasswordResetRequestDto, PasswordResetVerifyDto } from './dto/password-reset.dto';
import { PASSWORD_RESET_CODE_TTL_MS } from './limits';
import { SelfServiceIdentityService } from './self-service-identity.service';

const noBoundDevice = () => new AppException(409, 'NO_BOUND_DEVICE', 'ไม่มีเครื่องที่รับรหัสได้ ติดต่อผู้ดูแล');

type Reset = { notice: SecurityNotice; username: string };

@Injectable()
export class PasswordResetService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly identity: SelfServiceIdentityService,
    private readonly codes: AuthCodeRequestsService,
    private readonly notifier: SecurityNotifier,
    @Inject(AUTH_AUDIT) private readonly audit: AuthAudit,
  ) {}

  async request(dto: PasswordResetRequestDto): Promise<{ requestId: string; expiresIn: number }> {
    const user = await this.identity.verify({ employeeCode: dto.employeeCode, phone: dto.phone }, (candidate) =>
      verifyPassword(candidate.pinHash, dto.pin),
    );
    const { id } = await this.db.transaction(async (tx) => {
      const [receiver] = await tx
        .select({ id: PushTokens.Id })
        .from(PushTokens)
        .innerJoin(UserDevices, eq(UserDevices.Id, PushTokens.UserDeviceId))
        .where(
          and(
            eq(PushTokens.UserId, user.id),
            eq(PushTokens.IsRevoked, false),
            eq(UserDevices.IsRevoked, false),
            isNotNull(UserDevices.BoundAt),
          ),
        )
        .limit(1);
      if (!receiver) throw noBoundDevice();
      return this.codes.open(tx, {
        userId: user.id,
        purpose: AUTH_CODE_PURPOSE.PASSWORD_RESET,
        installationId: dto.installationId,
        status: AUTH_CODE_STATUS.CODE_SENT,
        codeTtlMs: PASSWORD_RESET_CODE_TTL_MS,
      });
    });
    await this.codes.enqueueAfterCommit(id);
    this.audit({ action: 'REQUEST_PASSWORD_RESET', userId: user.id, username: user.username, role: 'TEAM_LEADER', result: 1 });
    return { requestId: String(id), expiresIn: PASSWORD_RESET_CODE_TTL_MS / 1000 };
  }

  async verify(dto: PasswordResetVerifyDto): Promise<void> {
    const passwordHash = await hashPassword(dto.newPassword);
    const outcome = await this.db.transaction(async (tx): Promise<Reset | AppException> => {
      const verdict = await this.codes.verify(tx, {
        requestId: BigInt(dto.requestId),
        installationId: dto.installationId,
        code: dto.code,
        purpose: AUTH_CODE_PURPOSE.PASSWORD_RESET,
      });
      if (!verdict.ok) return verdict.error;
      const [user] = await tx
        .update(Users)
        .set({
          PasswordHash: passwordHash,
          LastSelfResetAt: sql`now()`,
          FailedLoginCount: 0,
          LockedUntil: null,
          SelfServiceFailedCount: 0,
          UpdatedAt: sql`now()`,
        })
        .where(
          and(
            eq(Users.Id, verdict.userId),
            eq(Users.IsDeleted, false),
            eq(Users.Status, USER_STATUS.ACTIVE),
            sql`${Users.RoleId} = (select ${Roles.Id} from ${Roles} where ${Roles.Code} = 'TEAM_LEADER')`,
          ),
        )
        .returning({ username: Users.Username });
      if (!user) return codeInvalid();
      return { notice: await this.notifier.record(tx, verdict.userId, 'password-reset', null), username: user.username };
    });
    if (outcome instanceof AppException) throw outcome;
    await this.notifier.publish([outcome.notice]);
    this.audit({
      action: 'RESET_PASSWORD_SELF',
      userId: outcome.notice.userId,
      username: outcome.username,
      role: 'TEAM_LEADER',
      result: 1,
    });
  }
}
