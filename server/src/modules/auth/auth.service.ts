import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { accessTokenOwner, signAccessToken } from '../../common/auth/access-token';
import type { AuthUser } from '../../common/auth/auth-user';
import { devicePinLocked } from '../../common/auth/device-session';
import { hashPassword, verifyPassword } from '../../common/auth/password';
import { isTeamScoped } from '../../common/auth/permission-catalog';
import { PermissionCheckService } from '../../common/auth/permission-check.service';
import { normalizeUsername } from '../../common/auth/username';
import { AppException } from '../../common/errors/app-exception';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB, DrizzleExecutor } from '../../db/db.types';
import { Roles, UserDevices, Users } from '../../db/schema';
import { AUTH_SETTINGS, type AuthSettings } from './auth-settings';
import { EntraTokenVerifier } from './azure/entra-token.verifier';
import { bindingRequiredFor, type BindingRequired } from './device-binding/binding-required';
import { toAuthUserView, type AuthUserView, type UserWithRole } from './auth.mapper';
import { USER_STATUS, checkLoginGate, decideFailure, lockedMessage } from './lockout';
import type { MobileDeviceDto } from './dto/mobile-device.dto';
import { deviceRevoked, TokensService } from './tokens.service';
import { UserDevicesService } from './user-devices.service';
import { REVOKE_REASON } from '../users/session-revocation.notifier';
import { NO_SETUP_CODE } from '../users/setup-code/setup-code';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { firstRow } from '../../common/validation/present';
import type { UserDeviceId, UserId } from '../../db/ids';

export type SignedIn = {
  accessToken: string;
  refreshToken: string;
  user: AuthUserView;
  device: { id: string; installationId: string } | null;
};

export type AuthAuditEvent = {
  action:
    | 'LOGIN'
    | 'LOGIN_FAILED'
    | 'LOGIN_SSO'
    | 'LOGIN_SSO_DENIED'
    | 'LOGOUT'
    | 'BIND_DEVICE'
    | 'PIN_LOGIN_FAILED'
    | 'PIN_LOCKED'
    | 'LOGIN_BIOMETRIC'
    | 'CHANGE_PIN'
    | 'RESET_PIN_SELF'
    | 'REQUEST_PASSWORD_RESET'
    | 'RESET_PASSWORD_SELF'
    | 'REQUEST_ACTIVATION'
    | 'ACTIVATE_ACCOUNT'
    | 'SELF_SERVICE_FAILED'
    | 'SELF_SERVICE_LOCKED'
    | 'REVOKE_DEVICE_SIGNED';
  userId: UserId | null;
  username: string | null;
  role?: string | null;
  result: 1 | 2;
  changes?: Record<string, unknown>;
};
export const AUTH_AUDIT = Symbol('AUTH_AUDIT');
export type AuthAudit = (event: AuthAuditEvent) => void;

type LoginAttempt = { kind: 'locked'; retryAfterMinutes: number } | { kind: 'counted'; locksForMinutes: number | null };

const invalidCredentials = () => new AppException(401, 'INVALID_CREDENTIALS', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
const disabled = () => new AppException(401, 'ACCOUNT_DISABLED', 'บัญชีนี้ถูกปิดใช้งาน ติดต่อผู้ดูแลระบบ');
const mobileRoleNotAllowed = () =>
  new AppException(403, 'MOBILE_ROLE_NOT_ALLOWED', 'แอปนี้สำหรับหัวหน้าทีม ใช้งานบทบาทอื่นผ่านเว็บ');
const locked = (minutes: number) =>
  new AppException(401, 'ACCOUNT_LOCKED_TEMPORARY', lockedMessage(minutes), { retryAfterMinutes: minutes });
const lockedSignedIn = (minutes: number) =>
  new AppException(423, 'ACCOUNT_LOCKED_TEMPORARY', lockedMessage(minutes), { retryAfterMinutes: minutes });

@Injectable()
export class AuthService {
  private timingHash: Promise<string> | null = null;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly tokens: TokensService,
    private readonly permissions: PermissionCheckService,
    @Inject(AUTH_SETTINGS) private readonly settings: AuthSettings,
    @Inject(AUTH_AUDIT) private readonly audit: AuthAudit,
    private readonly entra: EntraTokenVerifier,
    private readonly devices: UserDevicesService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async login(rawUsername: string, password: string, device?: MobileDeviceDto): Promise<SignedIn | BindingRequired> {
    const username = normalizeUsername(rawUsername);
    const [user] = await this.db
      .select({
        ...userColumns,
        PasswordHash: Users.PasswordHash,
        Status: Users.Status,
      })
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(and(sql`lower(${Users.Username}) = ${username}`, eq(Users.IsDeleted, false)))
      .limit(1);

    if (!user) {
      await verifyPassword(await this.dummyHash(), password);
      this.audit({ action: 'LOGIN_FAILED', userId: null, username, result: 2, changes: { reason: 'unknown-user' } });
      throw invalidCredentials();
    }

    const refuse = (reason: string, error: AppException): never => {
      this.audit({ action: 'LOGIN_FAILED', userId: user.Id, username, role: user.RoleCode, result: 2, changes: { reason } });
      throw error;
    };

    const attempt = await this.countAsFailedUntilProven(user.Id);
    if (attempt.kind === 'locked') return refuse('locked', locked(attempt.retryAfterMinutes));

    const wrongPassword = () =>
      attempt.locksForMinutes === null
        ? refuse('wrong-password', invalidCredentials())
        : refuse('wrong-password-locked', locked(attempt.locksForMinutes));
    const checkedHash = user.PasswordHash;
    const matches = await verifyPassword(checkedHash ?? (await this.dummyHash()), password);
    if (checkedHash === null || !matches) return wrongPassword();

    const enabled = user.Status === USER_STATUS.ACTIVE;
    const allowedHere = !device || isTeamScoped(user.RoleCode);
    const signedIn = await this.db.transaction(async (tx) => {
      const [unchanged] = await tx
        .update(Users)
        .set({ FailedLoginCount: 0, LockedUntil: null, ...(enabled && allowedHere ? { LastLoginAt: new Date() } : {}) })
        .where(and(eq(Users.Id, user.Id), eq(Users.PasswordHash, checkedHash)))
        .returning({ id: Users.Id });
      if (!unchanged) return wrongPassword();
      if (!enabled || !allowedHere) return null;
      return device ? bindingRequiredFor(tx, user.Id, device, 'login') : this.signIn(user, null, tx);
    });
    if (signedIn === null) return enabled ? refuse('mobile-role', mobileRoleNotAllowed()) : refuse('disabled', disabled());
    this.audit({
      action: 'LOGIN',
      userId: user.Id,
      username,
      role: user.RoleCode,
      result: 1,
      changes: device ? { bindingTicket: true } : undefined,
    });
    return signedIn;
  }

  async loginWithAzure(idToken: string, device?: MobileDeviceDto): Promise<SignedIn | BindingRequired> {
    const identity = await this.entra.verify(idToken);
    const select = () =>
      this.db
        .select({ ...userColumns, Status: Users.Status, SsoEnabled: Users.SsoEnabled, SsoVersion: Users.SsoVersion })
        .from(Users)
        .innerJoin(Roles, eq(Roles.Id, Users.RoleId));
    const [byOid] = await select()
      .where(and(eq(Users.AzureObjectId, identity.objectId), eq(Users.IsDeleted, false)))
      .limit(1);
    const [byEmail] = byOid
      ? [undefined]
      : await select()
          .where(
            and(
              sql`lower(${Users.Email}) = ${identity.email}`,
              isNull(Users.AzureObjectId),
              eq(Users.IsDeleted, false),
            ),
          )
          .limit(1);
    const user = byOid ?? byEmail;

    if (!user) {
      this.audit({ action: 'LOGIN_SSO_DENIED', userId: null, username: identity.email, result: 2, changes: { reason: 'no-account' } });
      throw new AppException(
        401,
        'SSO_ACCOUNT_NOT_FOUND',
        `บัญชี ${identity.email} ยังไม่ได้ลงทะเบียนในระบบ ติดต่อผู้ดูแลระบบ`,
      );
    }
    if (user.Status !== USER_STATUS.ACTIVE) {
      this.audit({
        action: 'LOGIN_SSO_DENIED',
        userId: user.Id,
        username: user.Username,
        role: user.RoleCode,
        result: 2,
        changes: { reason: 'disabled' },
      });
      throw disabled();
    }
    const denySso = () => {
      this.audit({
        action: 'LOGIN_SSO_DENIED', userId: user.Id, username: user.Username, role: user.RoleCode,
        result: 2, changes: { reason: 'sso-disabled' },
      });
      throw new AppException(403, 'SSO_DISABLED_FOR_USER', 'บัญชีนี้ถูกปิดการเข้าสู่ระบบผ่าน Microsoft กรุณาใช้ชื่อผู้ใช้และรหัสผ่าน');
    };
    if (!byOid || !user.SsoEnabled) denySso();
    if (device && !isTeamScoped(user.RoleCode)) {
      this.audit({
        action: 'LOGIN_SSO_DENIED',
        userId: user.Id,
        username: user.Username,
        role: user.RoleCode,
        result: 2,
        changes: { reason: 'mobile-role' },
      });
      throw mobileRoleNotAllowed();
    }

    const [updated] = await this.db
      .update(Users)
      .set({ FailedLoginCount: 0, LockedUntil: null, LastLoginAt: new Date() })
      .where(and(eq(Users.Id, user.Id), eq(Users.AzureObjectId, identity.objectId), eq(Users.SsoEnabled, true), eq(Users.SsoVersion, user.SsoVersion)))
      .returning({ id: Users.Id });
    if (!updated) denySso();
    const result = device
      ? await bindingRequiredFor(this.db, user.Id, device, 'login', undefined, user.SsoVersion)
      : await this.signIn(user, user.SsoVersion);
    this.audit({
      action: 'LOGIN_SSO',
      userId: user.Id,
      username: user.Username,
      role: user.RoleCode,
      result: 1,
      changes: device ? { bindingTicket: true } : undefined,
    });
    return result;
  }

  async signInBoundDevice(userId: UserId, userDeviceId: UserDeviceId, ssoVersion: number | null = null, executor: DrizzleExecutor = this.db): Promise<SignedIn> {
    if (executor === this.db) return this.db.transaction((tx) => this.signInBoundDevice(userId, userDeviceId, ssoVersion, tx));
    const user = await this.activeUser(userId, executor);
    if (!user || !isTeamScoped(user.RoleCode)) throw deviceRevoked();
    const [device] = await executor
      .select({ installationId: UserDevices.InstallationId, version: UserDevices.SessionVersion, lockedAt: UserDevices.PinLockedAt })
      .from(UserDevices)
      .where(
        and(
          eq(UserDevices.Id, userDeviceId),
          eq(UserDevices.UserId, userId),
          eq(UserDevices.IsRevoked, false),
          isNotNull(UserDevices.BoundAt),
        ),
      )
      .for('update');
    if (!device) throw deviceRevoked();
    if (device.lockedAt !== null) throw devicePinLocked();
    const permissions = await this.permissions.roleGrants(user.RoleId, user.RoleCode, executor);
    const refreshToken = await this.tokens.issueRefreshToken(user.Id, executor, userDeviceId, ssoVersion, device.version);
    return {
      accessToken: await this.accessToken(user, permissions, userDeviceId, ssoVersion, device.version),
      refreshToken,
      user: toAuthUserView(user, permissions),
      device: { id: userDeviceId.toString(), installationId: device.installationId },
    };
  }

  async refresh(raw: string): Promise<SignedIn> {
    const { userId, newRaw, userDeviceId, ssoVersion, deviceSessionVersion } = await this.tokens.rotate(raw);
    const user = await this.activeUser(userId);
    if (!user) {
      await this.db.transaction((tx) => this.tokens.revokeAllForUser(userId, tx));
      throw disabled();
    }
    if (userDeviceId && !isTeamScoped(user.RoleCode)) {
      await this.devices.revoke(userId, userDeviceId.toString());
      throw deviceRevoked();
    }
    const permissions = await this.permissions.roleGrants(user.RoleId, user.RoleCode);
    return {
      accessToken: await this.accessToken(user, permissions, userDeviceId, ssoVersion, deviceSessionVersion ?? undefined),
      refreshToken: newRaw,
      user: toAuthUserView(user, permissions),
      device: null,
    };
  }

  async isSessionOfAnotherAccount(raw: string, accessToken: string | null): Promise<boolean> {
    const askedBy = accessToken === null ? null : await accessTokenOwner(accessToken);
    if (askedBy === null) return false;
    const owner = await this.tokens.ownerOf(raw);
    return owner !== null && owner !== askedBy;
  }

  async logout(raw: string | undefined): Promise<void> {
    if (!raw) return;
    const ended = await this.db.transaction(async (tx) => {
      const session = await this.tokens.endSession(raw, tx);
      if (session === null) return null;
      if (session.userDeviceId && !(await isBound(tx, session.userDeviceId))) {
        await this.devices.revokePushTokensOfDevice(tx, session.userDeviceId);
      }
      const owner = firstRow(await tx
        .select({ username: Users.Username, role: Roles.Code })
        .from(Users)
        .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
        .where(eq(Users.Id, session.userId)));
      return { ...session, ...owner };
    });
    if (ended === null) return;
    this.audit({ action: 'LOGOUT', userId: ended.userId, username: ended.username, role: ended.role, result: 1 });
    if (ended.userDeviceId) this.devices.disconnect(ended.userDeviceId, REVOKE_REASON.LOGOUT);
  }

  async me(userId: UserId): Promise<AuthUserView> {
    const user = await this.activeUser(userId);
    if (!user) throw new AppException(401, 'UNAUTHORIZED', 'ยังไม่ได้เข้าสู่ระบบ');
    return toAuthUserView(user, await this.permissions.roleGrants(user.RoleId, user.RoleCode));
  }

  async changePassword(
    actor: Pick<AuthUser, 'id' | 'userDeviceId'>,
    oldPassword: string,
    newPassword: string,
    currentRaw?: string,
  ): Promise<void> {
    const deviceSession = Boolean(actor.userDeviceId);
    const policy = await this.settings.getLockoutPolicy();
    const failure = await this.db.transaction(async (tx) => {
      const [user] = await tx
        .select({
          PasswordHash: Users.PasswordHash,
          LockedUntil: Users.LockedUntil,
          FailedLoginCount: Users.FailedLoginCount,
        })
        .from(Users)
        .where(and(eq(Users.Id, actor.id), eq(Users.IsDeleted, false)))
        .limit(1)
        .for('update');
      if (!user) throw new AppException(401, 'UNAUTHORIZED', 'ยังไม่ได้เข้าสู่ระบบ');
      if (user.PasswordHash === null) {
        throw new AppException(400, 'PASSWORD_NOT_SET', 'บัญชีนี้เข้าสู่ระบบด้วยบัญชีองค์กร (Microsoft) จึงไม่มีรหัสผ่านให้เปลี่ยน');
      }
      const gate = checkLoginGate({ status: USER_STATUS.ACTIVE, lockedUntil: user.LockedUntil }, new Date());
      if (!gate.ok && gate.reason === 'temporary') throw lockedSignedIn(gate.retryAfterMinutes);
      if (!(await verifyPassword(user.PasswordHash, oldPassword))) {
        const next = decideFailure(
          { failedCount: user.FailedLoginCount, lockedUntil: user.LockedUntil },
          policy,
          new Date(),
        );
        await tx
          .update(Users)
          .set({ FailedLoginCount: next.failedCount, LockedUntil: next.lockedUntil })
          .where(eq(Users.Id, actor.id));
        return { lockMinutes: next.lockedUntil ? policy.lockMinutes : null };
      }
      const passwordHash = await hashPassword(newPassword);
      await tx
        .update(Users)
        .set({
          PasswordHash: passwordHash,
          UpdatedAt: new Date(),
          FailedLoginCount: 0,
          LockedUntil: null,
          ...NO_SETUP_CODE,
        })
        .where(eq(Users.Id, actor.id));
      await this.tokens.revokeAllForUser(actor.id, tx, deviceSession ? currentRaw : undefined);
      return null;
    });
    if (failure === null) {
      if (!deviceSession) {
        this.realtime.revokeUserSessions(actor.id, {
          scope: 'account',
          reason: REVOKE_REASON.CHANGE_PASSWORD,
          code: 'password-changed',
        });
      }
      return;
    }
    if (failure.lockMinutes !== null) throw lockedSignedIn(failure.lockMinutes);
    throw new AppException(400, 'INVALID_CURRENT_PASSWORD', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
  }

  private async countAsFailedUntilProven(userId: UserId): Promise<LoginAttempt> {
    const policy = await this.settings.getLockoutPolicy();
    return this.db.transaction(async (tx) => {
      const row = firstRow(await tx
        .select({ FailedLoginCount: Users.FailedLoginCount, LockedUntil: Users.LockedUntil })
        .from(Users)
        .where(eq(Users.Id, userId))
        .for('update'));
      const now = new Date();
      const gate = checkLoginGate({ status: USER_STATUS.ACTIVE, lockedUntil: row.LockedUntil }, now);
      if (!gate.ok && gate.reason === 'temporary') return { kind: 'locked', retryAfterMinutes: gate.retryAfterMinutes };
      const next = decideFailure({ failedCount: row.FailedLoginCount, lockedUntil: row.LockedUntil }, policy, now);
      await tx
        .update(Users)
        .set({ FailedLoginCount: next.failedCount, LockedUntil: next.lockedUntil })
        .where(eq(Users.Id, userId));
      return { kind: 'counted', locksForMinutes: next.lockedUntil ? policy.lockMinutes : null };
    });
  }

  private async signIn(user: UserWithRole, ssoVersion: number | null = null, executor: DrizzleExecutor = this.db): Promise<SignedIn> {
    const permissions = await this.permissions.roleGrants(user.RoleId, user.RoleCode, executor);
    const refreshToken = await this.tokens.issueRefreshToken(user.Id, executor, null, ssoVersion);
    return {
      accessToken: await this.accessToken(user, permissions, null, ssoVersion),
      refreshToken,
      user: toAuthUserView(user, permissions),
      device: null,
    };
  }

  private accessToken(
    user: UserWithRole,
    permissions: AuthUserView['permissions'],
    userDeviceId: UserDeviceId | null = null,
    ssoVersion: number | null = null,
    deviceSessionVersion?: number,
  ): Promise<string> {
    return signAccessToken({
      sub: user.Id.toString(),
      username: user.Username,
      roleId: user.RoleId.toString(),
      roleCode: user.RoleCode,
      permissions,
      ssoVersion,
      ...(userDeviceId !== null ? { did: userDeviceId.toString(), deviceSessionVersion } : {}),
    });
  }

  private async activeUser(userId: UserId, executor: DrizzleExecutor = this.db): Promise<UserWithRole | undefined> {
    const [user] = await executor
      .select(userColumns)
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(and(eq(Users.Id, userId), eq(Users.IsDeleted, false), eq(Users.Status, USER_STATUS.ACTIVE)))
      .limit(1);
    return user;
  }

  private dummyHash(): Promise<string> {
    this.timingHash ??= hashPassword('timing-equalizer-not-a-real-password');
    return this.timingHash;
  }
}



async function isBound(executor: DrizzleExecutor, userDeviceId: UserDeviceId): Promise<boolean> {
  const [row] = await executor
    .select({ id: UserDevices.Id })
    .from(UserDevices)
    .where(and(eq(UserDevices.Id, userDeviceId), isNotNull(UserDevices.BoundAt)));
  return Boolean(row);
}

const userColumns = {
  Id: Users.Id,
  Username: Users.Username,
  FirstName: Users.FirstName,
  LastName: Users.LastName,
  Email: Users.Email,
  RoleId: Users.RoleId,
  RoleCode: Roles.Code,
  RoleName: Roles.Name,
  HasPassword: sql<boolean>`${Users.PasswordHash} is not null`,
};
