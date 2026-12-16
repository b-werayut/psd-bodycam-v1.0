import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNotNull, or, isNull, sql } from 'drizzle-orm';
import { hashPassword, verifyPassword } from '../../../common/auth/password';
import { AppException } from '../../../common/errors/app-exception';
import { DRIZZLE } from '../../../db/db.constants';
import type { DrizzleDB, DrizzleTx } from '../../../db/db.types';
import { Roles, UserDevices, Users } from '../../../db/schema';
import { SecurityNotifier, type SecurityNotice } from '../../notifications/security-notifier';
import { streamUrlKey } from '../../streaming/url-seal';
import { REVOKE_REASON } from '../../users/session-revocation.notifier';
import { AUTH_AUDIT, AuthService, type AuthAudit, type SignedIn } from '../auth.service';
import { USER_STATUS } from '../lockout';
import { deviceRevoked } from '../tokens.service';
import { UserDevicesService, userDeviceNotFound } from '../user-devices.service';
import { pinTooWeak } from './device-binding.service';
import { verifyDeviceSignature } from './device-signature';
import type { PinChangeDto, PinLoginDto, PinResetDto, SignedRevokeDto } from './dto/pin.dto';
import { PIN_MAX_FAILURES } from './limits';
import { openPinChallenge, PIN_CHALLENGE_TTL_MS, sealPinChallenge } from './pin-challenge';
import { isWeakPin } from './pin-policy';
import { SelfServiceIdentityService } from './self-service-identity.service';

const challengeInvalid = () => new AppException(401, 'PIN_CHALLENGE_INVALID', 'คำขอหมดอายุ ลองใหม่อีกครั้ง');
const pinLocked = () =>
  new AppException(423, 'DEVICE_PIN_LOCKED', 'ใส่ PIN ผิดหลายครั้ง เครื่องถูกล็อก เข้าสู่ระบบด้วยรหัสผ่านหรือตั้ง PIN ใหม่');
const pinInvalid = (remainingAttempts: number) =>
  new AppException(401, 'PIN_INVALID', `PIN ไม่ถูกต้อง เหลืออีก ${remainingAttempts} ครั้ง`, { remainingAttempts });
const notBoundDevice = () => new AppException(403, 'FORBIDDEN', 'ใช้ได้จากแอปที่ผูกเครื่องแล้วเท่านั้น');

type DeviceForPin = {
  id: bigint;
  userId: bigint;
  username: string;
  publicKey: string | null;
  recoveryPublicKey: string | null;
  isRevoked: boolean;
  boundAt: Date | null;
  failedCount: number;
  lockedAt: Date | null;
  pinHash: string | null;
  active: boolean;
};

type PinVerdict = { ok: true; userId: bigint; deviceId: bigint } | { ok: false; error: AppException };

@Injectable()
export class PinAuthService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly auth: AuthService,
    private readonly identity: SelfServiceIdentityService,
    private readonly notifier: SecurityNotifier,
    private readonly devices: UserDevicesService,
    @Inject(AUTH_AUDIT) private readonly audit: AuthAudit,
  ) {}

  challenge(deviceId: string): { challenge: string; expiresIn: number } {
    return { challenge: sealPinChallenge(BigInt(deviceId), streamUrlKey()), expiresIn: PIN_CHALLENGE_TTL_MS / 1000 };
  }

  async login(dto: PinLoginDto): Promise<SignedIn> {
    const deviceId = BigInt(dto.deviceId);
    const nonceHash = this.nonceOf(dto.challenge, deviceId);
    const verdict = await this.db.transaction(async (tx): Promise<PinVerdict> => {
      const device = await lockDevice(tx, deviceId);
      if (!device) return { ok: false, error: challengeInvalid() };
      if (device.isRevoked || device.boundAt === null || device.publicKey === null) return { ok: false, error: deviceRevoked() };
      if (!verifyDeviceSignature(device.publicKey, dto.challenge, dto.signature)) return { ok: false, error: challengeInvalid() };
      if (!(await consumeNonce(tx, deviceId, nonceHash))) return { ok: false, error: challengeInvalid() };
      if (!device.active) return { ok: false, error: deviceRevoked() };
      return this.checkPin(tx, device, dto.pin);
    });
    if (!verdict.ok) throw verdict.error;
    return this.auth.signInBoundDevice(verdict.userId, verdict.deviceId);
  }

  async change(userId: bigint, userDeviceId: bigint | null | undefined, dto: PinChangeDto): Promise<void> {
    if (!userDeviceId) throw notBoundDevice();
    if (isWeakPin(dto.newPin)) throw pinTooWeak();
    const pinHash = await hashPassword(dto.newPin);
    const outcome = await this.db.transaction(async (tx): Promise<SecurityNotice | AppException> => {
      const device = await lockDevice(tx, userDeviceId);
      if (!device || device.userId !== userId || device.isRevoked || device.boundAt === null) return notBoundDevice();
      const verdict = await this.checkPin(tx, device, dto.currentPin);
      if (!verdict.ok) return verdict.error;
      await tx.update(Users).set({ PinHash: pinHash, PinSetAt: sql`now()` }).where(eq(Users.Id, userId));
      return this.notifier.record(tx, userId, 'pin-changed', userDeviceId);
    });
    if (outcome instanceof AppException) throw outcome;
    await this.notifier.publish([outcome]);
  }

  async reset(dto: PinResetDto): Promise<SignedIn> {
    const deviceId = BigInt(dto.deviceId);
    const nonceHash = this.nonceOf(dto.challenge, deviceId);
    if (isWeakPin(dto.newPin)) throw pinTooWeak();

    const user = await this.identity.verify({ employeeCode: dto.employeeCode, phone: dto.phone }, async (candidate) => {
      const [device] = await this.db
        .select({ recoveryPublicKey: UserDevices.RecoveryPublicKey })
        .from(UserDevices)
        .where(
          and(
            eq(UserDevices.Id, deviceId),
            eq(UserDevices.UserId, candidate.id),
            eq(UserDevices.IsRevoked, false),
            isNotNull(UserDevices.BoundAt),
          ),
        );
      return Boolean(device?.recoveryPublicKey && verifyDeviceSignature(device.recoveryPublicKey, dto.challenge, dto.signature));
    });

    const pinHash = await hashPassword(dto.newPin);
    const outcome = await this.db.transaction(async (tx): Promise<SecurityNotice | AppException> => {
      const device = await lockDevice(tx, deviceId);
      if (!device || device.userId !== user.id || device.isRevoked || device.boundAt === null) return deviceRevoked();
      if (!(await consumeNonce(tx, deviceId, nonceHash))) return challengeInvalid();
      await tx.update(Users).set({ PinHash: pinHash, PinSetAt: sql`now()`, LastSelfResetAt: sql`now()` }).where(eq(Users.Id, user.id));
      await tx.update(UserDevices).set({ PinFailedCount: 0, PinLockedAt: null }).where(eq(UserDevices.Id, deviceId));
      return this.notifier.record(tx, user.id, 'pin-reset', deviceId);
    });
    if (outcome instanceof AppException) throw outcome;
    await this.notifier.publish([outcome]);
    this.audit({ action: 'RESET_PIN_SELF', userId: user.id, username: user.username, role: 'TEAM_LEADER', result: 1 });
    return this.auth.signInBoundDevice(user.id, deviceId);
  }

  async revokeWithRecoveryKey(dto: SignedRevokeDto): Promise<void> {
    const signerId = BigInt(dto.deviceId);
    const targetId = BigInt(dto.targetDeviceId);
    const nonceHash = this.nonceOf(dto.challenge, signerId);
    const signer = await this.db.transaction(async (tx) => {
      await lockDevicesInIdOrder(tx, [signerId, targetId]);
      const device = await lockDevice(tx, signerId);
      if (!device) throw challengeInvalid();
      if (device.isRevoked || device.boundAt === null || device.recoveryPublicKey === null) throw deviceRevoked();
      if (!verifyDeviceSignature(device.recoveryPublicKey, dto.challenge, dto.signature)) throw challengeInvalid();
      if (!(await consumeNonce(tx, signerId, nonceHash))) throw challengeInvalid();
      if (!device.active) throw deviceRevoked();
      if (!(await this.devices.revokeInTx(tx, device.userId, targetId))) throw userDeviceNotFound();
      return device;
    });
    this.devices.disconnect(targetId, REVOKE_REASON.DEVICE);
    this.audit({
      action: 'REVOKE_DEVICE_SIGNED',
      userId: signer.userId,
      username: signer.username,
      role: 'TEAM_LEADER',
      result: 1,
      changes: { deviceId: dto.targetDeviceId, signerDeviceId: dto.deviceId },
    });
  }

  private nonceOf(challenge: string, deviceId: bigint): string {
    const opened = openPinChallenge(challenge, streamUrlKey());
    if (!opened || opened.deviceId !== deviceId) throw challengeInvalid();
    return opened.nonceHash;
  }

  private async checkPin(tx: DrizzleTx, device: DeviceForPin, pin: string): Promise<PinVerdict> {
    if (device.lockedAt !== null) return { ok: false, error: pinLocked() };
    const pinOk = device.pinHash !== null && (await verifyPassword(device.pinHash, pin));
    if (pinOk) {
      await tx
        .update(UserDevices)
        .set({ PinFailedCount: 0, LastSeenAt: sql`now()` })
        .where(eq(UserDevices.Id, device.id));
      return { ok: true, userId: device.userId, deviceId: device.id };
    }
    const failedCount = device.failedCount + 1;
    const lock = failedCount >= PIN_MAX_FAILURES;
    await tx
      .update(UserDevices)
      .set({ PinFailedCount: failedCount, ...(lock ? { PinLockedAt: sql`now()` } : {}) })
      .where(eq(UserDevices.Id, device.id));
    const changes = { deviceId: device.id.toString(), failedCount };
    this.audit({ action: lock ? 'PIN_LOCKED' : 'PIN_LOGIN_FAILED', userId: device.userId, username: device.username, result: 2, changes });
    return { ok: false, error: lock ? pinLocked() : pinInvalid(PIN_MAX_FAILURES - failedCount) };
  }
}

async function lockDevicesInIdOrder(tx: DrizzleTx, deviceIds: bigint[]): Promise<void> {
  await tx
    .select({ id: UserDevices.Id })
    .from(UserDevices)
    .where(inArray(UserDevices.Id, deviceIds))
    .orderBy(asc(UserDevices.Id))
    .for('update');
}

async function lockDevice(tx: DrizzleTx, deviceId: bigint): Promise<DeviceForPin | undefined> {
  const [row] = await tx
    .select({
      id: UserDevices.Id,
      userId: UserDevices.UserId,
      username: Users.Username,
      publicKey: UserDevices.PublicKey,
      recoveryPublicKey: UserDevices.RecoveryPublicKey,
      isRevoked: UserDevices.IsRevoked,
      boundAt: UserDevices.BoundAt,
      failedCount: UserDevices.PinFailedCount,
      lockedAt: UserDevices.PinLockedAt,
      pinHash: Users.PinHash,
      active: sql<boolean>`(${Users.Status} = ${USER_STATUS.ACTIVE} and not ${Users.IsDeleted} and ${Roles.Code} = 'TEAM_LEADER')`,
    })
    .from(UserDevices)
    .innerJoin(Users, eq(Users.Id, UserDevices.UserId))
    .innerJoin(Roles, eq(Roles.Id, Users.RoleId))
    .where(eq(UserDevices.Id, deviceId))
    .for('update', { of: UserDevices });
  return row;
}

async function consumeNonce(tx: DrizzleTx, deviceId: bigint, nonceHash: string): Promise<boolean> {
  const rows = await tx
    .update(UserDevices)
    .set({ LastNonce: nonceHash })
    .where(and(eq(UserDevices.Id, deviceId), or(isNull(UserDevices.LastNonce), sql`${UserDevices.LastNonce} <> ${nonceHash}`)))
    .returning({ id: UserDevices.Id });
  return rows.length > 0;
}
