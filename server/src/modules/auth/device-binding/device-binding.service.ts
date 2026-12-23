import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { hashPassword } from '../../../common/auth/password';
import { ssoVersionMatches } from '../../../common/auth/sso-session';
import { AppException } from '../../../common/errors/app-exception';
import { DRIZZLE } from '../../../db/db.constants';
import type { DrizzleDB, DrizzleTx } from '../../../db/db.types';
import { PushTokens, Roles, UserDevices, Users } from '../../../db/schema';
import { SecurityNotifier, type SecurityNotice } from '../../notifications/security-notifier';
import { streamUrlKey } from '../../streaming/url-seal';
import { REVOKE_REASON } from '../../users/session-revocation.notifier';
import { AUTH_AUDIT, AuthService, type AuthAudit, type SignedIn } from '../auth.service';
import { USER_STATUS } from '../lockout';
import { BIOMETRIC_DISABLED, NEXT_SESSION_VERSION, UserDevicesService } from '../user-devices.service';
import { boundDevicesOf, type BoundDeviceView } from './binding-required';
import { credentialStamp, openBindingTicket, type BindingTicket } from './binding-ticket';
import { canonicalDevicePublicKey } from './device-signature';
import type { DeviceBindingDto } from './dto/device-binding.dto';
import { MAX_BOUND_DEVICES } from './limits';
import { isWeakPin } from './pin-policy';
import type { UserDeviceId, UserId } from '../../../db/ids';

export const bindingTicketInvalid = () =>
  new AppException(401, 'BINDING_TICKET_INVALID', 'หมดเวลายืนยันตัวตน เข้าสู่ระบบใหม่อีกครั้ง');
export const pinTooWeak = () => new AppException(400, 'PIN_TOO_WEAK', 'PIN ง่ายเกินไป ห้ามใช้เลขเรียงหรือเลขเดียวกันทั้งชุด');
const invalidKey = () => new AppException(400, 'VALIDATION_FAILED', 'key ของเครื่องไม่ถูกต้อง');
const passwordRequired = () => new AppException(400, 'VALIDATION_FAILED', 'ต้องตั้งรหัสผ่านใหม่ก่อนเปิดใช้งาน');
const deviceNotFound = () => new AppException(404, 'USER_DEVICE_NOT_FOUND', 'ไม่พบเครื่องนี้');
const deviceLimitReached = (devices: BoundDeviceView[]) =>
  new AppException(409, 'DEVICE_LIMIT_REACHED', `ผูกเครื่องได้สูงสุด ${MAX_BOUND_DEVICES} เครื่อง เลือกเครื่องที่จะยกเลิก`, { devices });

type Bound = {
  userId: UserId;
  username: string;
  deviceId: UserDeviceId;
  replaced: UserDeviceId | null;
  rebound: boolean;
  notice: SecurityNotice;
  activated: boolean;
};

@Injectable()
export class DeviceBindingService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly auth: AuthService,
    private readonly devices: UserDevicesService,
    private readonly notifier: SecurityNotifier,
    @Inject(AUTH_AUDIT) private readonly audit: AuthAudit,
  ) {}

  async bind(dto: DeviceBindingDto): Promise<SignedIn> {
    const ticket = openBindingTicket(dto.bindingTicket, streamUrlKey());
    if (!ticket) throw bindingTicketInvalid();
    const publicKey = canonicalDevicePublicKey(dto.publicKey);
    const recoveryKey = canonicalDevicePublicKey(dto.recoveryPublicKey);
    if (!publicKey || !recoveryKey || publicKey === recoveryKey) throw invalidKey();
    if (isWeakPin(dto.pin)) throw pinTooWeak();
    const pinHash = await hashPassword(dto.pin);
    const passwordHash = dto.newPassword ? await hashPassword(dto.newPassword) : null;

    const { bound, session } = await this.db.transaction(async (tx) => {
      const bound = await this.bindLocked(tx, ticket, dto, pinHash, passwordHash);
      const session = await this.auth.signInBoundDevice(bound.userId, bound.deviceId, ticket.ssoVersion === undefined ? 0 : ticket.ssoVersion, tx);
      return { bound, session };
    });

    await this.notifier.publish([bound.notice]);
    if (bound.replaced !== null) this.devices.disconnect(bound.replaced, REVOKE_REASON.DEVICE);
    if (bound.rebound) this.devices.disconnect(bound.deviceId, REVOKE_REASON.DEVICE_REBOUND, 'device-rebound');
    const changes = {
      deviceId: bound.deviceId.toString(),
      replacedDeviceId: bound.replaced?.toString() ?? null,
      purpose: bound.activated ? 'activation' : 'login',
    };
    this.audit({ action: 'BIND_DEVICE', userId: bound.userId, username: bound.username, role: 'TEAM_LEADER', result: 1, changes });
    if (bound.activated) {
      this.audit({ action: 'ACTIVATE_ACCOUNT', userId: bound.userId, username: bound.username, role: 'TEAM_LEADER', result: 1 });
    }
    return session;
  }

  private async bindLocked(
    tx: DrizzleTx,
    ticket: BindingTicket,
    dto: DeviceBindingDto,
    pinHash: string,
    passwordHash: string | null,
  ): Promise<Bound> {
    const [user] = await tx
      .select({
        id: Users.Id,
        username: Users.Username,
        passwordHash: Users.PasswordHash,
        pinHash: Users.PinHash,
        azureObjectId: Users.AzureObjectId,
        ssoEnabled: Users.SsoEnabled,
        ssoVersion: Users.SsoVersion,
      })
      .from(Users)
      .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
      .where(
        and(
          eq(Users.Id, ticket.userId),
          eq(Users.IsDeleted, false),
          eq(Users.Status, USER_STATUS.ACTIVE),
          eq(Roles.Code, 'TEAM_LEADER'),
        ),
      )
      .for('update', { of: Users });
    if (!user || credentialStamp(user) !== ticket.stamp) throw bindingTicketInvalid();
    if (!ssoVersionMatches(user.ssoEnabled, user.ssoVersion, ticket.ssoVersion)) throw bindingTicketInvalid();

    const bound = await boundDevicesOf(tx, user.id);
    const activated = ticket.purpose === 'activation';
    if (activated) {
      if (user.passwordHash !== null || user.azureObjectId !== null || bound.length > 0) throw bindingTicketInvalid();
      if (passwordHash === null) throw passwordRequired();
    }

    const device = await this.devices.register(tx, user.id, {
      installationId: ticket.installationId,
      platform: ticket.platform,
      ...(ticket.deviceName !== null ? { deviceName: ticket.deviceName } : {}),
    });
    const others = bound.filter((d) => d.id !== device.id.toString());
    let replaced: UserDeviceId | null = null;
    if (dto.replaceDeviceId !== undefined) {
      if (!others.some((d) => d.id === dto.replaceDeviceId)) throw deviceNotFound();
      replaced = BigInt(dto.replaceDeviceId);
      await this.devices.revokeInTx(tx, user.id, replaced);
    } else if (others.length >= MAX_BOUND_DEVICES) {
      throw deviceLimitReached(others);
    }

    await this.devices.revokeSessionsInTx(tx, device.id);
    await tx
      .update(UserDevices)
      .set({
        PublicKey: dto.publicKey,
        RecoveryPublicKey: dto.recoveryPublicKey,
        BoundAt: sql`now()`,
        PinFailedCount: 0,
        PinLockedAt: null,
        LastNonce: randomBytes(32).toString('hex'),
        SessionVersion: NEXT_SESSION_VERSION,
        ...BIOMETRIC_DISABLED,
      })
      .where(eq(UserDevices.Id, device.id));
    await tx
      .update(Users)
      .set({
        PinHash: pinHash,
        PinSetAt: sql`now()`,
        ...(passwordHash !== null ? { PasswordHash: passwordHash, FailedLoginCount: 0, LockedUntil: null } : {}),
        UpdatedAt: sql`now()`,
      })
      .where(eq(Users.Id, user.id));
    if (dto.pushToken) {
      const owner = { UserId: user.id, UserDeviceId: device.id, Platform: ticket.platform, IsRevoked: false, FailureCount: 0 };
      await tx
        .insert(PushTokens)
        .values({ Token: dto.pushToken, ...owner })
        .onConflictDoUpdate({ target: PushTokens.Token, set: owner });
    }
    const notice = await this.notifier.record(tx, user.id, 'device-bound', device.id);
    return { userId: user.id, username: user.username, deviceId: device.id, replaced, rebound: bound.some((d) => d.id === device.id.toString()), notice, activated };
  }
}
