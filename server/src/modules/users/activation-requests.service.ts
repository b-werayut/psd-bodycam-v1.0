import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, type SQL, sql } from 'drizzle-orm';
import { AppException } from '../../common/errors/app-exception';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB, DrizzleTx } from '../../db/db.types';
import { AuthCodeRequests, Roles, Users } from '../../db/schema';
import { activationStateConflict, isPendingAccount } from '../auth/device-binding/activation.service';
import { AUTH_CODE_PURPOSE, AUTH_CODE_STATUS } from '../auth/device-binding/auth-code';
import { AuthCodeRequestsService } from '../auth/device-binding/auth-code-requests.service';
import { ACTIVATION_CODE_TTL_MS } from '../auth/device-binding/limits';
import { maskPhone } from '../auth/device-binding/phone';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { emitUsersChanged } from './user-events';
import type { AuthCodeRequestId, UserId } from '../../db/ids';

export type ActivationRequestView = {
  id: string;
  userId: string;
  displayName: string;
  employeeCode: string | null;
  phoneMasked: string | null;
  deviceName: string | null;
  platform: number | null;
  createdAt: string;
};

export type ActivationRequestLists = { data: ActivationRequestView[]; awaitingCode: ActivationRequestView[] };

const requestNotFound = () => new AppException(404, 'NOT_FOUND', 'ไม่พบคำขอ');

const isActivation = eq(AuthCodeRequests.Purpose, AUTH_CODE_PURPOSE.ACTIVATION);
const ofTeamLeader = and(eq(Roles.Code, 'TEAM_LEADER'), eq(Users.IsDeleted, false));
const awaitingApproval = and(
  eq(AuthCodeRequests.Status, AUTH_CODE_STATUS.PENDING_APPROVAL),
  gt(AuthCodeRequests.RequestExpiresAt, sql`now()`),
);
const issuedByResend = gt(AuthCodeRequests.CreatedAt, AuthCodeRequests.DecidedAt);
const resentCodeAwaitingUse = and(
  eq(AuthCodeRequests.Status, AUTH_CODE_STATUS.CODE_SENT),
  gt(AuthCodeRequests.CodeExpiresAt, sql`now()`),
  issuedByResend,
);

@Injectable()
export class ActivationRequestsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly codes: AuthCodeRequestsService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async list(): Promise<ActivationRequestLists> {
    const [data, awaitingCode] = await Promise.all([this.views(awaitingApproval), this.views(resentCodeAwaitingUse)]);
    return { data, awaitingCode };
  }

  private async views(state: SQL | undefined): Promise<ActivationRequestView[]> {
    const rows = await this.db
      .select({
        id: AuthCodeRequests.Id,
        userId: Users.Id,
        firstName: Users.FirstName,
        lastName: Users.LastName,
        employeeCode: Users.EmployeeCode,
        phone: Users.Phone,
        deviceName: AuthCodeRequests.DeviceName,
        platform: AuthCodeRequests.Platform,
        createdAt: AuthCodeRequests.CreatedAt,
      })
      .from(AuthCodeRequests)
      .innerJoin(Users, eq(Users.Id, AuthCodeRequests.UserId))
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(and(isActivation, ofTeamLeader, state))
      .orderBy(desc(AuthCodeRequests.CreatedAt), desc(AuthCodeRequests.Id));
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.userId),
      displayName: [r.firstName, r.lastName].filter(Boolean).join(' '),
      employeeCode: r.employeeCode,
      phoneMasked: maskPhone(r.phone),
      deviceName: r.deviceName,
      platform: r.platform,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async approve(actorId: UserId, requestId: AuthCodeRequestId): Promise<UserId> {
    const userId = await this.db.transaction(async (tx) => {
      const owner = await this.lockPending(tx, requestId);
      await tx
        .update(AuthCodeRequests)
        .set({ DecidedBy: actorId, DecidedAt: sql`now()` })
        .where(eq(AuthCodeRequests.Id, requestId));
      await this.codes.issueCode(tx, requestId, ACTIVATION_CODE_TTL_MS);
      return owner;
    });
    emitUsersChanged(this.realtime);
    await this.codes.enqueueAfterCommit(requestId);
    return userId;
  }

  async reject(actorId: UserId, requestId: AuthCodeRequestId): Promise<UserId> {
    const userId = await this.db.transaction(async (tx) => {
      const owner = await this.lockPending(tx, requestId);
      await tx
        .update(AuthCodeRequests)
        .set({ Status: AUTH_CODE_STATUS.REJECTED, DecidedBy: actorId, DecidedAt: sql`now()` })
        .where(eq(AuthCodeRequests.Id, requestId));
      return owner;
    });
    emitUsersChanged(this.realtime);
    return userId;
  }

  private async lockPending(tx: DrizzleTx, requestId: AuthCodeRequestId): Promise<UserId> {
    const [row] = await tx
      .select({
        status: AuthCodeRequests.Status,
        expired: sql<boolean>`coalesce(${AuthCodeRequests.RequestExpiresAt} <= now(), true)`,
        userId: Users.Id,
        passwordHash: Users.PasswordHash,
        azureObjectId: Users.AzureObjectId,
      })
      .from(AuthCodeRequests)
      .innerJoin(Users, eq(Users.Id, AuthCodeRequests.UserId))
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(and(eq(AuthCodeRequests.Id, requestId), isActivation, ofTeamLeader))
      .for('update', { of: AuthCodeRequests });
    if (!row) throw requestNotFound();
    if (row.status !== AUTH_CODE_STATUS.PENDING_APPROVAL || row.expired) throw activationStateConflict();
    const pending = await isPendingAccount(tx, { id: row.userId, passwordHash: row.passwordHash, azureObjectId: row.azureObjectId });
    if (!pending) throw activationStateConflict();
    return row.userId;
  }
}
