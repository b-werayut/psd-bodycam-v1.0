import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, inArray, isNotNull, sql } from 'drizzle-orm';
import { AuditWriterService } from '../../../common/audit/audit-writer.service';
import { normalizeUsername } from '../../../common/auth/username';
import type { RoleCode } from '../../../common/auth/permission-catalog';
import { AppException } from '../../../common/errors/app-exception';
import { DRIZZLE } from '../../../db/db.constants';
import type { DrizzleDB, DrizzleTx } from '../../../db/db.types';
import { Roles, Users } from '../../../db/schema';
import { USER_STATUS } from '../../auth/lockout';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { emitUsersChanged } from '../user-events';
import { SetupCodeRequestPublisher, type SetupCodeRequestedEvent } from './setup-code-request.publisher';
import { SETUP_CODE_REQUEST_VISIBLE_MS, setupCodeRequestSkip, setupCodeRoles, type SetupCodeRequestSkip } from './setup-code';
import { present } from '../../../common/validation/present';
import type { UserId } from '../../../db/ids';

export type SetupCodeRequestView = {
  userId: string;
  username: string;
  displayName: string;
  roleName: string;
  requestedAt: string;
};

type Requester = {
  Id: UserId;
  Username: string;
  FirstName: string;
  LastName: string;
  RoleCode: RoleCode;
  Status: number;
  SetupCodeRequestedAt: Date | null;
};

type Outcome = { user: Requester | undefined; skip: SetupCodeRequestSkip | null };

const requestNotFound = () => new AppException(404, 'NOT_FOUND', 'ไม่พบคำขอ');

const displayNameOf = (user: { FirstName: string; LastName: string }) => [user.FirstName, user.LastName].filter(Boolean).join(' ');

const visibleRequest = () =>
  and(
    eq(Users.IsDeleted, false),
    inArray(Roles.Code, setupCodeRoles()),
    isNotNull(Users.SetupCodeRequestedAt),
    gt(Users.SetupCodeRequestedAt, sql`now() - make_interval(secs => ${SETUP_CODE_REQUEST_VISIBLE_MS / 1000})`),
  );

@Injectable()
export class SetupCodeRequestService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly audit: AuditWriterService,
    private readonly publisher: SetupCodeRequestPublisher,
    private readonly realtime: RealtimeGateway,
  ) {}

  async request(rawUsername: string): Promise<void> {
    const username = normalizeUsername(rawUsername);
    const { user, skip } = await this.db.transaction((tx) => this.record(tx, username));

    this.audit.write({
      action: 'REQUEST_SETUP_CODE',
      result: skip ? 2 : 1,
      resourceType: 'Users',
      resourceId: user?.Id ?? null,
      userId: user?.Id ?? null,
      actorUsername: username,
      actorRole: user?.RoleCode ?? null,
      changes: skip ? { reason: skip } : null,
    });
    if (skip || !user) return;
    await this.publisher.publish(this.eventOf(user));
  }

  async list(): Promise<SetupCodeRequestView[]> {
    const rows = await this.db
      .select({
        Id: Users.Id,
        Username: Users.Username,
        FirstName: Users.FirstName,
        LastName: Users.LastName,
        RoleName: Roles.Name,
        SetupCodeRequestedAt: Users.SetupCodeRequestedAt,
      })
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(visibleRequest())
      .orderBy(desc(Users.SetupCodeRequestedAt), desc(Users.Id));
    return rows.map((r) => ({
      userId: String(r.Id),
      username: r.Username,
      displayName: displayNameOf(r),
      roleName: r.RoleName,
      requestedAt: present(r.SetupCodeRequestedAt, 'setup code request time').toISOString(),
    }));
  }

  async dismiss(userId: UserId): Promise<UserId> {
    const target = this.db
      .select({ id: Users.Id })
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(and(eq(Users.Id, userId), visibleRequest()));
    const cleared = await this.db
      .update(Users)
      .set({ SetupCodeRequestedAt: null })
      .where(inArray(Users.Id, target))
      .returning({ id: Users.Id });
    if (cleared.length === 0) throw requestNotFound();
    emitUsersChanged(this.realtime);
    return userId;
  }

  private async record(tx: DrizzleTx, username: string): Promise<Outcome> {
    const [user] = await tx
      .select({
        Id: Users.Id,
        Username: Users.Username,
        FirstName: Users.FirstName,
        LastName: Users.LastName,
        RoleCode: Roles.Code,
        Status: Users.Status,
        SetupCodeRequestedAt: Users.SetupCodeRequestedAt,
      })
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(and(sql`lower(${Users.Username}) = ${username}`, eq(Users.IsDeleted, false)))
      .limit(1)
      .for('update', { of: Users });

    const requester = user && {
      roleCode: user.RoleCode,
      active: user.Status === USER_STATUS.ACTIVE,
      requestedAt: user.SetupCodeRequestedAt,
    };
    const skip = setupCodeRequestSkip(requester, new Date());
    if (!skip && user) await tx.update(Users).set({ SetupCodeRequestedAt: sql`now()` }).where(eq(Users.Id, user.Id));
    return { user, skip };
  }

  private eventOf(user: Requester): SetupCodeRequestedEvent {
    return { userId: String(user.Id), username: user.Username, displayName: displayNameOf(user) };
  }
}
