import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, ilike, inArray, ne, or, sql, type SQL } from 'drizzle-orm';
import type { AuthUser } from '../../common/auth/auth-user';
import { hashPassword } from '../../common/auth/password';
import { normalizeUsername } from '../../common/auth/username';
import { AppException } from '../../common/errors/app-exception';
import { likePattern } from '../../common/http/page-query.dto';
import { paged, type Paged } from '../../common/http/paged';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB, DrizzleTx } from '../../db/db.types';
import { AuthCodeRequests, PushTokens, Roles, UserDevices, Users } from '../../db/schema';
import { AUTH_CODE_PURPOSE, AUTH_CODE_STATUS } from '../auth/device-binding/auth-code';
import { normalizePhone } from '../auth/device-binding/phone';
import { UNBOUND, UserDevicesService, type RevokedDevice, type UserDeviceView } from '../auth/user-devices.service';
import { USER_STATUS } from '../auth/lockout';
import { reassignLeaderRef } from '../booking-integration/projection/leader-ref-reassign';
import { emitStreamStatus, type StreamSessionRow } from '../streaming/stream-session';
import { TokensService } from '../auth/tokens.service';
import { assertAssignableRole, canSeeUser, requireRoleCode } from './admin-protection';
import { NO_SETUP_CODE, setupCodeApplies } from './setup-code/setup-code';
import { SetupCodeService, type IssuedSetupCode } from './setup-code/setup-code.service';
import type { CreateUserDto } from './dto/create-user.dto';
import type { QueryUsersDto } from './dto/query-users.dto';
import type { UpdateUserDto } from './dto/update-user.dto';
import {
  REVOKE_REASON,
  SESSION_REVOCATION_NOTIFIER,
  type SessionRevocationNotifier,
} from './session-revocation.notifier';
import { planUserAccessChange, userAccessBlockerOf } from './user-access-rules';
import { toUserRow, type CreatedUserView, type UserJoinedRow, type UserRowView } from './users.mapper';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { emitUsersChanged } from './user-events';
import { uniqueViolationOf } from '../../common/errors/pg-error';
import { firstRow, present } from '../../common/validation/present';
import { isSuperAdmin, isTeamScoped, ROLE_CODES, type RoleCode } from '../../common/auth/permission-catalog';
import type { AuthCodeRequestId, RoleId, UserDeviceId, UserId } from '../../db/ids';

const notFound = () => new AppException(404, 'NOT_FOUND', 'ไม่พบผู้ใช้');

const UNIQUE_CODES: Record<string, [string, string]> = {
  UQ_Users_Username: ['USERNAME_TAKEN', 'ชื่อผู้ใช้นี้ถูกใช้แล้ว'],
  UQ_Users_Email: ['EMAIL_TAKEN', 'อีเมลนี้ถูกใช้กับบัญชีอื่นแล้ว'],
  UQ_Users_AzureObjectId: ['AZURE_ACCOUNT_TAKEN', 'บัญชี Microsoft นี้ผูกกับผู้ใช้อื่นแล้ว'],
  UQ_Users_BookingEmployeeRef: ['EMPLOYEE_REF_TAKEN', 'รหัสอ้างอิง Booking นี้ผูกกับบัญชีอื่นแล้ว'],
  UQ_Users_EmployeeCode: ['EMPLOYEE_CODE_TAKEN', 'รหัสพนักงานนี้ถูกใช้แล้ว'],
};

const SELF_SERVICE_MESSAGE = {
  web: 'ผู้ใช้ต้องตั้งรหัสผ่านเอง ใช้ปุ่มออกรหัสตั้งค่า',
  mobile: 'ผู้ใช้ต้องตั้งรหัสผ่านเองในแอป ใช้ปุ่มรีเซ็ตการเข้าใช้',
} as const;
const passwordSelfService = (roleCode: RoleCode) =>
  new AppException(400, 'PASSWORD_SELF_SERVICE', SELF_SERVICE_MESSAGE[isTeamScoped(roleCode) ? 'mobile' : 'web']);
const setupCodeNotApplicable = () =>
  new AppException(400, 'SETUP_CODE_NOT_APPLICABLE', 'ใช้ได้เฉพาะบัญชีผู้ใช้เว็บ');
const userSetsPassword = (roleCode: RoleCode) => !isSuperAdmin(roleCode);
const assertPhoneForRole = (roleCode: RoleCode, phone: string | null | undefined): void => {
  if (!isTeamScoped(roleCode) || normalizePhone(phone ?? null) !== null) return;
  throw new AppException(400, 'PHONE_REQUIRED', 'หัวหน้าทีมต้องมีเบอร์โทร เพราะใช้ยืนยันตัวตนตอนเปิดใช้งานแอป');
};
const assertEmployeeRefForRole = (roleCode: RoleCode, employeeRef: string | null | undefined): void => {
  if (!employeeRef || isTeamScoped(roleCode)) return;
  throw new AppException(400, 'EMPLOYEE_REF_NOT_APPLICABLE', 'รหัสอ้างอิง Booking ใช้ได้เฉพาะบัญชีหัวหน้าทีม');
};
const mobileAccessNotApplicable = () =>
  new AppException(400, 'MOBILE_ACCESS_NOT_APPLICABLE', 'ใช้ได้เฉพาะบัญชีหัวหน้าทีม');

const boundDevices = sql`${UserDevices} where ${UserDevices.UserId} = ${Users.Id} and ${UserDevices.BoundAt} is not null and not ${UserDevices.IsRevoked}`;

const columns = {
  Id: Users.Id,
  Username: Users.Username,
  FirstName: Users.FirstName,
  LastName: Users.LastName,
  Email: Users.Email,
  Phone: Users.Phone,
  RoleId: Users.RoleId,
  RoleCode: Roles.Code,
  RoleName: Roles.Name,
  Status: Users.Status,
  LastLoginAt: Users.LastLoginAt,
  AzureObjectId: Users.AzureObjectId,
  SsoEnabled: Users.SsoEnabled,
  BookingEmployeeRef: Users.BookingEmployeeRef,
  EmployeeCode: Users.EmployeeCode,
  SetupCodeExpiresAt: Users.SetupCodeExpiresAt,
  SetupCodeRequestedAt: Users.SetupCodeRequestedAt,
  HasPassword: sql<boolean>`${Users.PasswordHash} is not null`,
  BoundDeviceCount: sql<number>`(select count(*)::int from ${boundDevices})`,
  LastBoundAt: sql<Date | null>`(select max(${UserDevices.BoundAt}) from ${boundDevices})`.mapWith(UserDevices.BoundAt),
  LastSelfResetAt: Users.LastSelfResetAt,
  SelfServiceLockedAt: Users.SelfServiceLockedAt,
  PendingActivationRequestId: sql<AuthCodeRequestId | null>`(select max(${AuthCodeRequests.Id}) from ${AuthCodeRequests}
    where ${AuthCodeRequests.UserId} = ${Users.Id} and ${AuthCodeRequests.Purpose} = ${AUTH_CODE_PURPOSE.ACTIVATION}
    and ${AuthCodeRequests.Status} = ${AUTH_CODE_STATUS.PENDING_APPROVAL} and ${AuthCodeRequests.RequestExpiresAt} > now())`.mapWith(
    AuthCodeRequests.Id,
  ),
};

@Injectable()
export class UsersService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly tokens: TokensService,
    private readonly setupCodes: SetupCodeService,
    @Inject(SESSION_REVOCATION_NOTIFIER) private readonly notifier: SessionRevocationNotifier,
    private readonly devices: UserDevicesService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async list(actor: AuthUser, q: QueryUsersDto): Promise<Paged<UserRowView>> {
    const where = and(...this.listFilters(actor, q));
    const [rows, totals] = await Promise.all([
      this.db
        .select(columns)
        .from(Users)
        .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
        .where(where)
        .orderBy(asc(Users.Username))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize),
      this.db.select({ total: count() }).from(Users).innerJoin(Roles, eq(Roles.Id, Users.RoleId)).where(where),
    ]);
    return paged(
      rows.map((r) => toUserRow(r, actor)),
      Number(firstRow(totals).total),
      q.page,
      q.pageSize,
    );
  }

  async findOne(actor: AuthUser, id: UserId): Promise<UserRowView> {
    return toUserRow(await this.visible(actor, id), actor);
  }

  async create(actor: AuthUser, dto: CreateUserDto): Promise<CreatedUserView> {
    const roleCode = requireRoleCode(dto.roleCode);
    assertAssignableRole(actor.roleCode, roleCode);
    if (dto.password && userSetsPassword(roleCode)) throw passwordSelfService(roleCode);
    assertPhoneForRole(roleCode, dto.phone);
    assertEmployeeRefForRole(roleCode, dto.bookingEmployeeRef);
    const roleId = await this.roleIdOf(roleCode);
    const username = normalizeUsername(dto.username);
    const employeeRef = dto.bookingEmployeeRef ?? null;
    const employeeCode = dto.employeeCode;
    await this.assertAvailable({
      username,
      email: dto.email,
      azureObjectId: dto.azureObjectId,
      bookingEmployeeRef: employeeRef,
      employeeCode,
    });

    const passwordHash = dto.password ? await hashPassword(dto.password) : null;
    const issueCode = setupCodeApplies(roleCode) && !dto.azureObjectId;
    const { row, issued } = await this.db.transaction(async (tx) => {
      const inserted = firstRow(await tx
        .insert(Users)
        .values({
          Username: username,
          FirstName: dto.firstName,
          LastName: dto.lastName,
          Email: dto.email ?? null,
          Phone: dto.phone ?? null,
          RoleId: roleId,
          PasswordHash: passwordHash,
          AzureObjectId: dto.azureObjectId ?? null,
          SsoEnabled: Boolean(dto.azureObjectId),
          BookingEmployeeRef: employeeRef,
          EmployeeCode: employeeCode,
          Status: USER_STATUS.ACTIVE,
          CreatedBy: actor.id,
          UpdatedBy: actor.id,
        })
        .returning({ Id: Users.Id })
        .catch(rethrowUnique));
      if (employeeRef !== null) await reassignLeaderRef(tx, inserted.Id, employeeRef);
      const code: IssuedSetupCode | null = issueCode ? await this.setupCodes.issue(tx, inserted.Id) : null;
      return { row: inserted, issued: code };
    });
    emitUsersChanged(this.realtime);
    return {
      ...(await this.findOne(actor, row.Id)),
      setupCode: issued?.setupCode ?? null,
      setupCodeExpiresAt: issued?.setupCodeExpiresAt ?? null,
    };
  }

  async update(actor: AuthUser, id: UserId, dto: UpdateUserDto): Promise<UserRowView> {
    const target = await this.visible(actor, id);
    const nextRole = dto.roleCode === undefined ? target.RoleCode : requireRoleCode(dto.roleCode);
    if (dto.password && userSetsPassword(nextRole)) throw passwordSelfService(nextRole);
    const roleChanged = nextRole !== target.RoleCode;
    if (roleChanged || dto.phone !== undefined) {
      assertPhoneForRole(nextRole, dto.phone === undefined ? target.Phone : dto.phone);
    }
    const username = dto.username === undefined ? undefined : normalizeUsername(dto.username);
    const microsoftLinked = Boolean(target.AzureObjectId || dto.azureObjectId);
    if (microsoftLinked && username !== undefined && username !== normalizeUsername(target.Username)) {
      throw new AppException(
        409, 'MICROSOFT_USERNAME_READ_ONLY',
        'ชื่อผู้ใช้ของบัญชีนี้อ้างอิงจาก Microsoft ให้แก้ไขที่ Microsoft',
      );
    }
    if (microsoftLinked && (
      (dto.firstName !== undefined && dto.firstName !== target.FirstName) ||
      (dto.lastName !== undefined && dto.lastName !== target.LastName) ||
      (dto.email !== undefined && dto.email !== target.Email)
    )) {
      throw new AppException(
        409, 'MICROSOFT_PROFILE_READ_ONLY',
        'ชื่อ นามสกุล และอีเมลของบัญชีนี้อ้างอิงจาก Microsoft ให้แก้ไขที่ Microsoft แล้วซิงก์ข้อมูลอีกครั้ง',
      );
    }
    const changes: Partial<typeof Users.$inferInsert> = { UpdatedAt: new Date(), UpdatedBy: actor.id };

    if (dto.roleCode !== undefined) {
      assertAssignableRole(actor.roleCode, nextRole);
      if (roleChanged && id === actor.id) {
        throw new AppException(400, 'CANNOT_CHANGE_OWN_ROLE', 'เปลี่ยนบทบาทของตัวเองไม่ได้');
      }
      changes.RoleId = await this.roleIdOf(nextRole);
      if (!setupCodeApplies(nextRole)) Object.assign(changes, NO_SETUP_CODE);
    }
    if (username !== undefined) changes.Username = username;
    if (dto.firstName !== undefined) changes.FirstName = dto.firstName;
    if (dto.lastName !== undefined) changes.LastName = dto.lastName;
    if (dto.email !== undefined) changes.Email = dto.email;
    if (dto.phone !== undefined) changes.Phone = dto.phone;
    if (dto.azureObjectId !== undefined) changes.AzureObjectId = dto.azureObjectId;
    const roleClearsRef = roleChanged && !isTeamScoped(nextRole);
    const employeeRef = roleClearsRef ? null : dto.bookingEmployeeRef;
    const refChanged = roleClearsRef || (employeeRef !== undefined && employeeRef !== target.BookingEmployeeRef);
    if (refChanged) {
      assertEmployeeRefForRole(nextRole, dto.bookingEmployeeRef);
      changes.BookingEmployeeRef = employeeRef;
    }
    if (dto.employeeCode !== undefined) changes.EmployeeCode = dto.employeeCode;
    await this.assertAvailable(
      {
        username,
        email: dto.email,
        azureObjectId: dto.azureObjectId,
        bookingEmployeeRef: changes.BookingEmployeeRef,
        employeeCode: dto.employeeCode,
      },
      id,
    );
    if (dto.password) {
      changes.PasswordHash = await hashPassword(dto.password);
      changes.FailedLoginCount = 0;
      changes.LockedUntil = null;
    }

    const { revokedSso, endedStreams, leftTeamIds } = await this.db.transaction(async (tx) => {
      let revoked: { version: number; reason: string } | null = null;
      let ended: StreamSessionRow[] = [];
      if (roleChanged) await this.keepOneSuperAdmin(tx, target);
      if (dto.ssoEnabled !== undefined || dto.azureObjectId !== undefined) {
        const [current] = await tx.select({ enabled: Users.SsoEnabled, version: Users.SsoVersion, azureObjectId: Users.AzureObjectId, roleCode: Roles.Code })
          .from(Users).innerJoin(Roles, eq(Roles.Id, Users.RoleId))
          .where(and(eq(Users.Id, id), eq(Users.IsDeleted, false))).for('update', { of: Users });
        if (!current || !canSeeUser(actor.roleCode, current.roleCode)) throw notFound();
        const azureObjectId = dto.azureObjectId === undefined ? current.azureObjectId : dto.azureObjectId;
        if (dto.ssoEnabled === true && azureObjectId === null) {
          throw new AppException(409, 'SSO_ACCOUNT_NOT_LINKED', 'เชื่อมบัญชี Microsoft ก่อนเปิด SSO');
        }
        const enabled = azureObjectId !== null && (dto.ssoEnabled ?? current.enabled);
        changes.SsoEnabled = enabled;
        if (current.enabled && (!enabled || azureObjectId !== current.azureObjectId)) {
          changes.SsoVersion = current.version + 1;
          revoked = { version: current.version, reason: enabled ? REVOKE_REASON.SSO_ACCOUNT_CHANGED : REVOKE_REASON.SSO_DISABLED };
        }
      }
      await tx.update(Users).set(changes).where(eq(Users.Id, id)).catch(rethrowUnique);
      if (changes.BookingEmployeeRef) assertEmployeeRefForRole(await this.currentRole(tx, id), changes.BookingEmployeeRef);
      if (revoked !== null) ended = await this.tokens.revokeSsoForUser(id, tx);
      const left = refChanged ? (await reassignLeaderRef(tx, id, employeeRef ?? null)).leftTeamIds : [];
      return { revokedSso: revoked, endedStreams: ended, leftTeamIds: left };
    });
    if (leftTeamIds.length > 0) this.realtime.leaveTeamRooms(id, leftTeamIds);
    if (dto.password) await this.cutAllSessions(id, REVOKE_REASON.PASSWORD_RESET);
    else if (roleChanged && isTeamScoped(target.RoleCode)) await this.cutAllSessions(id, REVOKE_REASON.ROLE_CHANGED);
    else {
      if (revokedSso !== null) {
        this.notifier.notify(id, { scope: 'account', reason: revokedSso.reason, code: 'sso-disabled', ssoVersion: revokedSso.version });
        for (const stream of endedStreams) emitStreamStatus(this.realtime, stream);
      }
      if (roleChanged) this.realtime.dropUserSockets(id);
    }
    emitUsersChanged(this.realtime);
    return this.findOne(actor, id);
  }

  async issueSetupCode(actor: AuthUser, id: UserId): Promise<IssuedSetupCode> {
    const target = await this.visible(actor, id);
    if (!setupCodeApplies(target.RoleCode)) throw setupCodeNotApplicable();
    const issued = await this.setupCodes.issue(this.db, id);
    emitUsersChanged(this.realtime);
    return issued;
  }

  async setAccess(actor: AuthUser, id: UserId, enabled: boolean) {
    const target = await this.visible(actor, id);
    if (userAccessBlockerOf(id, actor.id, enabled) === 'self') {
      throw new AppException(400, 'CANNOT_SUSPEND_SELF', 'ระงับบัญชีของตัวเองไม่ได้');
    }

    const plan = planUserAccessChange(target.Status, enabled);
    await this.db.transaction(async (tx) => {
      if (!enabled) await this.keepOneSuperAdmin(tx, target);
      await tx
        .update(Users)
        .set({
          Status: plan.status,
          UpdatedAt: new Date(),
          UpdatedBy: actor.id,
          ...(enabled ? { FailedLoginCount: 0, LockedUntil: null } : {}),
        })
        .where(eq(Users.Id, id));
    });
    const cut = plan.cutSessions
      ? await this.cutAllSessions(id, REVOKE_REASON.SUSPENDED)
      : { revokedSessions: 0, revokedPushTokens: 0 };

    emitUsersChanged(this.realtime);
    return { userId: id.toString(), username: target.Username, enabled, changed: plan.changed, ...cut };
  }

  async resetMobileAccess(actor: AuthUser, id: UserId): Promise<UserRowView> {
    await this.teamLeader(actor, id);
    await this.db.transaction(async (tx) => {
      await tx
        .update(Users)
        .set({
          PasswordHash: null,
          PinHash: null,
          PinSetAt: null,
          SelfServiceFailedCount: 0,
          SelfServiceLockedAt: null,
          FailedLoginCount: 0,
          LockedUntil: null,
          UpdatedAt: new Date(),
          UpdatedBy: actor.id,
        })
        .where(eq(Users.Id, id));
      await tx
        .update(AuthCodeRequests)
        .set({ Status: AUTH_CODE_STATUS.SUPERSEDED, CodeSealed: null })
        .where(
          and(
            eq(AuthCodeRequests.UserId, id),
            inArray(AuthCodeRequests.Status, [AUTH_CODE_STATUS.PENDING_APPROVAL, AUTH_CODE_STATUS.CODE_SENT, AUTH_CODE_STATUS.EXPIRED]),
          ),
        );
    });
    await this.cutAllSessions(id, REVOKE_REASON.ACCESS_RESET);
    return this.findOne(actor, id);
  }

  async listDevices(actor: AuthUser, id: UserId): Promise<{ data: UserDeviceView[] }> {
    await this.teamLeader(actor, id);
    return this.devices.listBound(id);
  }

  async revokeDevice(actor: AuthUser, id: UserId, deviceId: UserDeviceId): Promise<RevokedDevice> {
    await this.teamLeader(actor, id);
    return this.devices.revokeBound(id, deviceId, REVOKE_REASON.DEVICE_BY_ADMIN);
  }

  async unlockSelfService(actor: AuthUser, id: UserId): Promise<UserRowView> {
    await this.teamLeader(actor, id);
    await this.db
      .update(Users)
      .set({ SelfServiceFailedCount: 0, SelfServiceLockedAt: null, UpdatedAt: new Date(), UpdatedBy: actor.id })
      .where(eq(Users.Id, id));
    emitUsersChanged(this.realtime);
    return this.findOne(actor, id);
  }

  async remove(actor: AuthUser, id: UserId): Promise<void> {
    const target = await this.visible(actor, id);
    if (id === actor.id) throw new AppException(400, 'CANNOT_DELETE_SELF', 'ลบบัญชีของตัวเองไม่ได้');

    await this.db.transaction(async (tx) => {
      await this.keepOneSuperAdmin(tx, target);
      const now = new Date();
      await tx
        .update(Users)
        .set({ IsDeleted: true, DeletedAt: now, DeletedBy: actor.id, UpdatedAt: now, UpdatedBy: actor.id })
        .where(eq(Users.Id, id));
    });
    await this.cutAllSessions(id, REVOKE_REASON.DELETED);
  }

  async cutAllSessions(userId: UserId, reason: string): Promise<{ revokedSessions: number; revokedPushTokens: number }> {
    const result = await this.db.transaction(async (tx) => {
      await tx.select({ id: Users.Id }).from(Users).where(eq(Users.Id, userId)).for('no key update');
      await tx.update(UserDevices).set(UNBOUND).where(eq(UserDevices.UserId, userId));
      const revokedSessions = await this.tokens.revokeAllForUser(userId, tx);
      const pushed = await tx
        .update(PushTokens)
        .set({ IsRevoked: true })
        .where(and(eq(PushTokens.UserId, userId), eq(PushTokens.IsRevoked, false)))
        .returning({ Id: PushTokens.Id });
      return { revokedSessions, revokedPushTokens: pushed.length };
    });
    this.notifier.notify(userId, { scope: 'account', reason });
    emitUsersChanged(this.realtime);
    return result;
  }

  private listFilters(actor: AuthUser, q: QueryUsersDto): (SQL | undefined)[] {
    const out: (SQL | undefined)[] = [eq(Users.IsDeleted, false)];
    if (!isSuperAdmin(actor.roleCode)) out.push(ne(Roles.Code, 'SUPER_ADMIN'));
    if (q.accountType === 'mobile') out.push(inArray(Roles.Code, ROLE_CODES.filter(isTeamScoped)));
    if (q.accountType === 'web') out.push(inArray(Roles.Code, ROLE_CODES.filter((code) => !isTeamScoped(code))));
    if (q.roleCode) out.push(sql`${Roles.Code} = ${q.roleCode}`);
    if (q.status) out.push(eq(Users.Status, q.status));
    const term = q.q?.trim();
    if (term) {
      const like = likePattern(term);
      out.push(or(
        ilike(Users.Username, like),
        ilike(sql`concat_ws(' ', ${Users.FirstName}, nullif(${Users.LastName}, ''))`, like),
        ilike(Users.Email, like),
        ilike(Users.EmployeeCode, like),
      ));
    }
    return out;
  }

  private async visible(actor: AuthUser, id: UserId): Promise<UserJoinedRow> {
    const [row] = await this.db
      .select(columns)
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(and(eq(Users.Id, id), eq(Users.IsDeleted, false)))
      .limit(1);
    if (!row || !canSeeUser(actor.roleCode, row.RoleCode)) throw notFound();
    return row;
  }

  private async teamLeader(actor: AuthUser, id: UserId): Promise<UserJoinedRow> {
    const target = await this.visible(actor, id);
    if (!isTeamScoped(target.RoleCode)) throw mobileAccessNotApplicable();
    return target;
  }

  private async keepOneSuperAdmin(tx: DrizzleTx, leaving: Pick<UserJoinedRow, 'Id' | 'RoleCode'>): Promise<void> {
    if (!isSuperAdmin(leaving.RoleCode)) return;
    const active = await tx
      .select({ Id: Users.Id })
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(and(eq(Roles.Code, 'SUPER_ADMIN'), eq(Users.Status, USER_STATUS.ACTIVE), eq(Users.IsDeleted, false)))
      .orderBy(asc(Users.Id))
      .for('update', { of: Users });
    if (active.some(({ Id }) => Id !== leaving.Id)) return;
    throw new AppException(409, 'LAST_SUPER_ADMIN', 'ต้องเหลือผู้ดูแลระบบสูงสุดที่ใช้งานได้อย่างน้อย 1 บัญชี');
  }

  private async currentRole(tx: DrizzleTx, id: UserId): Promise<RoleCode> {
    return firstRow(
      await tx.select({ Code: Roles.Code }).from(Users).innerJoin(Roles, eq(Roles.Id, Users.RoleId)).where(eq(Users.Id, id)),
    ).Code;
  }

  private async roleIdOf(code: RoleCode): Promise<RoleId> {
    return firstRow(await this.db.select({ Id: Roles.Id }).from(Roles).where(eq(Roles.Code, code)).limit(1)).Id;
  }

  private async assertAvailable(
    values: {
      username?: string;
      email?: string | null;
      azureObjectId?: string | null;
      bookingEmployeeRef?: string | null;
      employeeCode?: string | null;
    },
    exceptId?: UserId,
  ): Promise<void> {
    const checks: [keyof typeof UNIQUE_CODES, SQL | undefined][] = [
      ['UQ_Users_Username', values.username ? sql`lower(${Users.Username}) = ${values.username}` : undefined],
      ['UQ_Users_Email', values.email ? sql`lower(${Users.Email}) = lower(${values.email})` : undefined],
      ['UQ_Users_AzureObjectId', values.azureObjectId ? eq(Users.AzureObjectId, values.azureObjectId) : undefined],
      [
        'UQ_Users_BookingEmployeeRef',
        values.bookingEmployeeRef ? eq(Users.BookingEmployeeRef, values.bookingEmployeeRef) : undefined,
      ],
      ['UQ_Users_EmployeeCode', values.employeeCode ? sql`lower(${Users.EmployeeCode}) = lower(${values.employeeCode})` : undefined],
    ];
    for (const [constraint, condition] of checks) {
      if (!condition) continue;
      const [taken] = await this.db
        .select({ Id: Users.Id })
        .from(Users)
        .where(and(condition, eq(Users.IsDeleted, false), exceptId ? ne(Users.Id, exceptId) : undefined))
        .limit(1);
      if (taken) {
        const [code, message] = present(UNIQUE_CODES[constraint], constraint);
        throw new AppException(409, code, message);
      }
    }
  }
}

function rethrowUnique(error: unknown): never {
  const constraint = uniqueViolationOf(error)?.constraint;
  const taken = constraint ? UNIQUE_CODES[constraint] : undefined;
  if (taken) throw new AppException(409, taken[0], taken[1]);
  throw error;
}

