import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app-exception';
import { DRIZZLE } from '../../../db/db.constants';
import type { DrizzleDB, DrizzleExecutor } from '../../../db/db.types';
import { AuthCodeRequests, Roles, Users } from '../../../db/schema';
import { streamUrlKey } from '../../streaming/url-seal';
import { AUTH_AUDIT, type AuthAudit } from '../auth.service';
import { USER_STATUS } from '../lockout';
import { ActivationRequestPublisher } from './activation-request.publisher';
import { AUTH_CODE_PURPOSE, AUTH_CODE_STATUS } from './auth-code';
import { AuthCodeRequestsService } from './auth-code-requests.service';
import { boundDevicesOf, credentialStampOf } from './binding-required';
import { BINDING_TICKET_TTL_MS, sealBindingTicket } from './binding-ticket';
import type { ActivationRequestDto, ActivationStatus, ActivationVerifyDto } from './dto/activation.dto';
import { ACTIVATION_CODE_TTL_MS, ACTIVATION_REQUEST_TTL_MS } from './limits';
import { mobileAccessState } from './mobile-access-state';
import { SelfServiceIdentityService } from './self-service-identity.service';
import type { AuthCodeRequestId, UserId } from '../../../db/ids';

const requestNotFound = () => new AppException(404, 'NOT_FOUND', 'ไม่พบคำขอ');
export const activationStateConflict = () =>
  new AppException(409, 'ACTIVATION_REQUEST_STATE_CONFLICT', 'คำขอนี้ดำเนินการไปแล้วหรือหมดอายุ');

const RESEND_WINDOW_MS = 86_400_000;

export async function isPendingAccount(
  db: DrizzleExecutor,
  user: { id: UserId; passwordHash: string | null; azureObjectId: string | null },
): Promise<boolean> {
  const bound = await boundDevicesOf(db, user.id);
  const state = mobileAccessState({
    hasPassword: user.passwordHash !== null,
    hasAzure: user.azureObjectId !== null,
    boundDeviceCount: bound.length,
  });
  return state === 'pending';
}

@Injectable()
export class ActivationService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly identity: SelfServiceIdentityService,
    private readonly codes: AuthCodeRequestsService,
    private readonly publisher: ActivationRequestPublisher,
    @Inject(AUTH_AUDIT) private readonly audit: AuthAudit,
  ) {}

  async request(dto: ActivationRequestDto): Promise<{ requestId: string }> {
    const user = await this.identity.verify({ employeeCode: dto.employeeCode, phone: dto.phone }, (candidate, tx) =>
      isPendingAccount(tx, candidate),
    );
    const { id } = await this.db.transaction((tx) =>
      this.codes.open(tx, {
        userId: user.id,
        purpose: AUTH_CODE_PURPOSE.ACTIVATION,
        installationId: dto.installationId,
        platform: dto.platform,
        deviceName: dto.deviceName ?? null,
        pushToken: dto.pushToken,
        status: AUTH_CODE_STATUS.PENDING_APPROVAL,
        requestTtlMs: ACTIVATION_REQUEST_TTL_MS,
      }),
    );
    await this.publisher.publish(id, 'request');
    this.audit({ action: 'REQUEST_ACTIVATION', userId: user.id, username: user.username, role: 'TEAM_LEADER', result: 1 });
    return { requestId: String(id) };
  }

  async status(requestId: AuthCodeRequestId, installationId: string): Promise<{ status: ActivationStatus }> {
    const [row] = await this.db
      .select({
        installationId: AuthCodeRequests.InstallationId,
        status: AuthCodeRequests.Status,
        requestExpired: sql<boolean>`coalesce(${AuthCodeRequests.RequestExpiresAt} <= now(), false)`,
        codeExpired: sql<boolean>`coalesce(${AuthCodeRequests.CodeExpiresAt} <= now(), false)`,
      })
      .from(AuthCodeRequests)
      .where(and(eq(AuthCodeRequests.Id, requestId), eq(AuthCodeRequests.Purpose, AUTH_CODE_PURPOSE.ACTIVATION)));
    if (!row || row.installationId !== installationId.toLowerCase()) throw requestNotFound();
    return { status: statusName(row.status, row.requestExpired, row.codeExpired) };
  }

  async verify(dto: ActivationVerifyDto): Promise<{ bindingTicket: string; expiresIn: number }> {
    const verdict = await this.db.transaction((tx) =>
      this.codes.verify(tx, {
        requestId: BigInt(dto.requestId),
        installationId: dto.installationId,
        code: dto.code,
        purpose: AUTH_CODE_PURPOSE.ACTIVATION,
      }),
    );
    if (!verdict.ok) throw verdict.error;
    const bindingTicket = sealBindingTicket(
      {
        userId: verdict.userId,
        installationId: dto.installationId.toLowerCase(),
        platform: verdict.platform === 2 ? 2 : 1,
        deviceName: verdict.deviceName,
        purpose: 'activation',
        stamp: await credentialStampOf(this.db, verdict.userId),
        ssoVersion: null,
      },
      streamUrlKey(),
    );
    return { bindingTicket, expiresIn: BINDING_TICKET_TTL_MS / 1000 };
  }

  async resend(requestId: AuthCodeRequestId, installationId: string): Promise<{ requestId: string }> {
    const { id } = await this.db.transaction(async (tx) => {
      await this.codes.lockOwner(tx, requestId);
      const [row] = await tx
        .select({
          userId: AuthCodeRequests.UserId,
          installationId: AuthCodeRequests.InstallationId,
          status: AuthCodeRequests.Status,
          platform: AuthCodeRequests.Platform,
          deviceName: AuthCodeRequests.DeviceName,
          pushToken: AuthCodeRequests.PushToken,
          decidedBy: AuthCodeRequests.DecidedBy,
          decidedAt: AuthCodeRequests.DecidedAt,
          withinWindow: sql<boolean>`coalesce(${AuthCodeRequests.DecidedAt} > now() - ${`${RESEND_WINDOW_MS} milliseconds`}::interval, false)`,
        })
        .from(AuthCodeRequests)
        .where(and(eq(AuthCodeRequests.Id, requestId), eq(AuthCodeRequests.Purpose, AUTH_CODE_PURPOSE.ACTIVATION)))
        .for('update');
      if (!row || row.installationId !== installationId.toLowerCase()) throw requestNotFound();
      const resendable = row.status === AUTH_CODE_STATUS.CODE_SENT || row.status === AUTH_CODE_STATUS.EXPIRED;
      if (!resendable || !row.withinWindow || row.decidedAt === null) throw activationStateConflict();
      const [owner] = await tx
        .select({ id: Users.Id, passwordHash: Users.PasswordHash, azureObjectId: Users.AzureObjectId })
        .from(Users)
        .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
        .where(
          and(
            eq(Users.Id, row.userId),
            eq(Users.IsDeleted, false),
            eq(Users.Status, USER_STATUS.ACTIVE),
            eq(Roles.Code, 'TEAM_LEADER'),
          ),
        );
      if (!owner || !(await isPendingAccount(tx, owner))) throw activationStateConflict();
      return this.codes.open(tx, {
        userId: row.userId,
        purpose: AUTH_CODE_PURPOSE.ACTIVATION,
        installationId: row.installationId,
        ...(row.platform !== null ? { platform: row.platform } : {}),
        deviceName: row.deviceName,
        pushToken: row.pushToken,
        status: AUTH_CODE_STATUS.CODE_SENT,
        codeTtlMs: ACTIVATION_CODE_TTL_MS,
        decided: { by: row.decidedBy, at: row.decidedAt },
      });
    });
    await this.codes.enqueueAfterCommit(id);
    await this.publisher.publish(id, 'resend');
    return { requestId: String(id) };
  }
}

function statusName(status: number, requestExpired: boolean, codeExpired: boolean): ActivationStatus {
  switch (status) {
    case AUTH_CODE_STATUS.PENDING_APPROVAL:
      return requestExpired ? 'expired' : 'pending-approval';
    case AUTH_CODE_STATUS.CODE_SENT:
      return codeExpired ? 'expired' : 'code-sent';
    case AUTH_CODE_STATUS.USED:
      return 'used';
    case AUTH_CODE_STATUS.REJECTED:
      return 'rejected';
    default:
      return 'expired';
  }
}
