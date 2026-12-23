import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { devicePinLocked, deviceSessionRevoked } from '../../../common/auth/device-session';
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
import { BIOMETRIC_DISABLED, NEXT_SESSION_VERSION, UserDevicesService, userDeviceNotFound } from '../user-devices.service';
import { openBiometricChallenge, sealBiometricChallenge } from './biometric-challenge';
import { pinTooWeak } from './device-binding.service';
import { canonicalDevicePublicKey, verifyDeviceSignature } from './device-signature';
import type { BiometricLoginDto, EnableBiometricDto } from './dto/biometric.dto';
import type { PinChangeDto, PinLoginDto, PinResetDto, SignedRevokeDto } from './dto/pin.dto';
import { PIN_MAX_FAILURES } from './limits';
import { openPinChallenge, PIN_CHALLENGE_TTL_MS, sealPinChallenge } from './pin-challenge';
import { isWeakPin } from './pin-policy';
import { SelfServiceIdentityService } from './self-service-identity.service';
import type { UserDeviceId, UserId } from '../../../db/ids';

const challengeInvalid = () => new AppException(401, 'PIN_CHALLENGE_INVALID', 'คำขอหมดอายุ ลองใหม่อีกครั้ง');
const recoveryKeyInvalid = () => new AppException(401, 'RECOVERY_KEY_INVALID', 'key กู้ PIN ใช้ไม่ได้ กรุณาเข้าสู่ระบบและผูกเครื่องใหม่');
const pinInvalid = (remainingAttempts: number) =>
  new AppException(401, 'PIN_INVALID', `PIN ไม่ถูกต้อง เหลืออีก ${remainingAttempts} ครั้ง`, { remainingAttempts });
const notBoundDevice = () => new AppException(403, 'FORBIDDEN', 'ใช้ได้จากแอปที่ผูกเครื่องแล้วเท่านั้น');
const biometricChallengeInvalid = () => new AppException(401, 'BIOMETRIC_CHALLENGE_INVALID', 'คำขอ biometric ไม่ถูกต้องหรือหมดอายุ ลองใหม่อีกครั้ง');
const biometricNotEnabled = () => new AppException(401, 'BIOMETRIC_NOT_ENABLED', 'เครื่องนี้ยังไม่ได้เปิดใช้ biometric ให้เข้าสู่ระบบด้วย PIN');

type DeviceForPin = {
  id: UserDeviceId;
  userId: UserId;
  username: string;
  publicKey: string | null;
  recoveryPublicKey: string | null;
  biometricPublicKey: string | null;
  biometricChallengeVersion: string;
  sessionVersion: number;
  isRevoked: boolean;
  boundAt: Date | null;
  failedCount: number;
  lockedAt: Date | null;
  pinHash: string | null;
  active: boolean;
};

type PinFailure = { ok: false; error: AppException; lockedNow?: boolean };
type PinVerdict = { ok: true } | PinFailure;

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

  async challenge(deviceId: string): Promise<{ challenge: string; expiresIn: number }> {
    const id: UserDeviceId = BigInt(deviceId);
    const [device] = await this.db.select({ lastNonce: UserDevices.LastNonce }).from(UserDevices).where(eq(UserDevices.Id, id));
    return { challenge: sealPinChallenge(id, streamUrlKey(), new Date(), device?.lastNonce ?? null), expiresIn: PIN_CHALLENGE_TTL_MS / 1000 };
  }

  async login(dto: PinLoginDto): Promise<SignedIn> {
    const deviceId: UserDeviceId = BigInt(dto.deviceId);
    const result = await this.db.transaction(async (tx): Promise<PinFailure | { ok: true; session: SignedIn }> => {
      const device = await lockDevice(tx, deviceId);
      if (!device) return { ok: false, error: challengeInvalid() };
      if (device.isRevoked || device.boundAt === null || device.publicKey === null) return { ok: false, error: deviceRevoked() };
      if (!verifyDeviceSignature(device.publicKey, dto.challenge, dto.signature)) return { ok: false, error: challengeInvalid() };
      if (!device.active) return { ok: false, error: deviceRevoked() };
      if (!(await this.consumeChallenge(tx, deviceId, dto.challenge))) return { ok: false, error: challengeInvalid() };
      const verdict = await this.checkPin(tx, device, dto.pin);
      if (!verdict.ok) return verdict;
      return { ok: true, session: await this.auth.signInBoundDevice(device.userId, device.id, null, tx) };
    });
    if (!result.ok) this.rejectPin(deviceId, result);
    return result.session;
  }

  async biometricChallenge(deviceId: string): Promise<{ challenge: string; expiresIn: number }> {
    const id: UserDeviceId = BigInt(deviceId);
    const [device] = await this.db
      .select({ version: UserDevices.BiometricChallengeVersion })
      .from(UserDevices)
      .where(eq(UserDevices.Id, id));
    return {
      challenge: sealBiometricChallenge(id, device?.version ?? randomUUID(), streamUrlKey()),
      expiresIn: PIN_CHALLENGE_TTL_MS / 1000,
    };
  }

  async enableBiometric(userId: UserId, userDeviceId: UserDeviceId | null | undefined, dto: EnableBiometricDto, sessionVersion?: number): Promise<void> {
    if (!userDeviceId || userDeviceId !== BigInt(dto.deviceId)) throw notBoundDevice();
    const key = canonicalDevicePublicKey(dto.publicKey);
    if (!key) throw new AppException(400, 'VALIDATION_FAILED', 'key สำหรับ biometric ไม่ถูกต้อง');

    const outcome = await this.db.transaction(async (tx) => {
      const device = await lockDevice(tx, userDeviceId);
      if (!device || device.userId !== userId || device.isRevoked || !device.boundAt || !device.active || !device.publicKey) throw notBoundDevice();
      this.verifySession(device, sessionVersion);
      if (key === canonicalDevicePublicKey(device.publicKey) || key === canonicalDevicePublicKey(device.recoveryPublicKey ?? '')) {
        throw new AppException(400, 'VALIDATION_FAILED', 'ต้องสร้าง key สำหรับ biometric แยกจาก key เดิม');
      }
      this.verifyBiometricChallenge(device, dto, key);
      if (!verifyDeviceSignature(device.publicKey, `biometric-enable:${dto.challenge}:${dto.publicKey}`, dto.deviceSignature)) {
        throw biometricChallengeInvalid();
      }
      const verdict = await this.checkPin(tx, device, dto.currentPin);
      await tx
        .update(UserDevices)
        .set({
          BiometricChallengeVersion: randomUUID(),
          ...(verdict.ok ? { BiometricPublicKey: key } : {}),
        })
        .where(eq(UserDevices.Id, device.id));
      const notice = verdict.ok ? await this.notifier.record(tx, userId, 'biometric-enabled', device.id) : null;
      return { verdict, notice };
    });
    if (!outcome.verdict.ok) this.rejectPin(userDeviceId, outcome.verdict);
    if (outcome.notice) await this.notifier.publish([outcome.notice]);
  }

  async disableBiometric(userId: UserId, userDeviceId: UserDeviceId | null | undefined, sessionVersion?: number): Promise<void> {
    if (!userDeviceId) throw notBoundDevice();
    await this.db.transaction(async (tx) => {
      const device = await lockDevice(tx, userDeviceId);
      if (!device || device.userId !== userId || device.isRevoked || !device.boundAt || !device.active) throw notBoundDevice();
      this.verifySession(device, sessionVersion);
      await tx.update(UserDevices).set(BIOMETRIC_DISABLED).where(eq(UserDevices.Id, device.id));
    });
  }

  async loginWithBiometric(dto: BiometricLoginDto): Promise<SignedIn> {
    const session = await this.db.transaction(async (tx) => {
      const device = await lockDevice(tx, BigInt(dto.deviceId));
      if (!device) throw biometricChallengeInvalid();
      if (device.isRevoked || !device.boundAt || !device.active || !device.pinHash) throw deviceRevoked();
      if (!device.biometricPublicKey) throw biometricNotEnabled();
      this.verifyBiometricChallenge(device, dto, device.biometricPublicKey);
      if (device.lockedAt !== null) throw devicePinLocked();
      // Rotating the version under the device lock invalidates every outstanding challenge for this key.
      await tx
        .update(UserDevices)
        .set({ BiometricChallengeVersion: randomUUID(), LastSeenAt: sql`now()` })
        .where(eq(UserDevices.Id, device.id));
      return this.auth.signInBoundDevice(device.userId, device.id, null, tx);
    });
    this.audit({ action: 'LOGIN_BIOMETRIC', userId: BigInt(session.user.id), username: session.user.username, role: 'TEAM_LEADER', result: 1, changes: { deviceId: dto.deviceId } });
    return session;
  }

  private verifyBiometricChallenge(device: DeviceForPin, dto: BiometricLoginDto, key: string): void {
    const version = openBiometricChallenge(dto.challenge, device.id, streamUrlKey());
    if (version !== device.biometricChallengeVersion || !verifyDeviceSignature(key, dto.challenge, dto.signature)) {
      throw biometricChallengeInvalid();
    }
  }

  async change(userId: UserId, userDeviceId: UserDeviceId | null | undefined, dto: PinChangeDto, sessionVersion?: number): Promise<void> {
    if (!userDeviceId) throw notBoundDevice();
    if (isWeakPin(dto.newPin)) throw pinTooWeak();
    const pinHash = await hashPassword(dto.newPin);
    const outcome = await this.db.transaction(async (tx): Promise<SecurityNotice | PinFailure> => {
      const device = await lockDevice(tx, userDeviceId);
      if (!device || device.userId !== userId || device.isRevoked || device.boundAt === null || !device.active) throw notBoundDevice();
      this.verifySession(device, sessionVersion);
      const verdict = await this.checkPin(tx, device, dto.currentPin);
      if (!verdict.ok) return verdict;
      await tx.update(Users).set({ PinHash: pinHash, PinSetAt: sql`now()` }).where(eq(Users.Id, userId));
      return this.notifier.record(tx, userId, 'pin-changed', userDeviceId);
    });
    if ('ok' in outcome) this.rejectPin(userDeviceId, outcome);
    await this.notifier.publish([outcome]);
  }

  async reset(dto: PinResetDto): Promise<SignedIn> {
    const deviceId: UserDeviceId = BigInt(dto.deviceId);
    const nonce = this.nonceOf(dto.challenge, deviceId);
    if (isWeakPin(dto.newPin)) throw pinTooWeak();

    const message = `pin-reset:${dto.challenge}:${dto.newPin}`;
    const user = await this.identity.verify({ employeeCode: dto.employeeCode, phone: dto.phone }, async (candidate, tx) => {
      const [device] = await tx
        .select({ recoveryPublicKey: UserDevices.RecoveryPublicKey, publicKey: UserDevices.PublicKey, lastNonce: UserDevices.LastNonce })
        .from(UserDevices)
        .where(
          and(
            eq(UserDevices.Id, deviceId),
            eq(UserDevices.UserId, candidate.id),
            eq(UserDevices.IsRevoked, false),
            isNotNull(UserDevices.BoundAt),
          ),
        );
      if (!device?.recoveryPublicKey || !verifyDeviceSignature(device.recoveryPublicKey, message, dto.signature)) return false;
      this.verifyRecoveryKey(device);
      if (device.lastNonce !== nonce.previousNonceHash) throw challengeInvalid();
      return true;
    });

    const pinHash = await hashPassword(dto.newPin);
    const { notice, session } = await this.db.transaction(async (tx) => {
      const device = await lockDevice(tx, deviceId);
      if (!device || device.userId !== user.id || device.isRevoked || device.boundAt === null || !device.active) throw deviceRevoked();
      this.verifyRecoveryKey(device);
      if (!device.recoveryPublicKey || !verifyDeviceSignature(device.recoveryPublicKey, message, dto.signature)) throw challengeInvalid();
      if (!(await this.consumeChallenge(tx, deviceId, dto.challenge))) throw challengeInvalid();
      await tx.update(Users).set({ PinHash: pinHash, PinSetAt: sql`now()`, LastSelfResetAt: sql`now()` }).where(eq(Users.Id, user.id));
      await tx.update(UserDevices).set({ PinFailedCount: 0, PinLockedAt: null }).where(eq(UserDevices.Id, deviceId));
      const notice = await this.notifier.record(tx, user.id, 'pin-reset', deviceId);
      const session = await this.auth.signInBoundDevice(user.id, deviceId, null, tx);
      return { notice, session };
    });
    await this.notifier.publish([notice]);
    this.audit({ action: 'RESET_PIN_SELF', userId: user.id, username: user.username, role: 'TEAM_LEADER', result: 1 });
    return session;
  }

  async revokeWithRecoveryKey(dto: SignedRevokeDto): Promise<void> {
    const signerId: UserDeviceId = BigInt(dto.deviceId);
    const targetId: UserDeviceId = BigInt(dto.targetDeviceId);
    this.nonceOf(dto.challenge, signerId);
    const signer = await this.db.transaction(async (tx) => {
      await lockAccountForDevice(tx, signerId);
      await lockDevicesInIdOrder(tx, [signerId, targetId]);
      const device = await lockDevice(tx, signerId);
      if (!device) throw challengeInvalid();
      if (device.isRevoked || device.boundAt === null || device.recoveryPublicKey === null) throw deviceRevoked();
      if (!device.active) throw deviceRevoked();
      this.verifyRecoveryKey(device);
      if (!verifyDeviceSignature(device.recoveryPublicKey, `device-revoke:${dto.challenge}:${dto.targetDeviceId}`, dto.signature)) throw challengeInvalid();
      if (!(await this.consumeChallenge(tx, signerId, dto.challenge))) throw challengeInvalid();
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

  private nonceOf(challenge: string, deviceId: UserDeviceId) {
    const opened = openPinChallenge(challenge, streamUrlKey());
    if (!opened || opened.deviceId !== deviceId) throw challengeInvalid();
    return opened;
  }

  private async consumeChallenge(tx: DrizzleTx, deviceId: UserDeviceId, challenge: string): Promise<boolean> {
    const nonce = this.nonceOf(challenge, deviceId);
    const rows = await tx
      .update(UserDevices)
      .set({ LastNonce: nonce.nonceHash })
      .where(and(eq(UserDevices.Id, deviceId), sql`${UserDevices.LastNonce} is not distinct from ${nonce.previousNonceHash}`))
      .returning({ id: UserDevices.Id });
    return rows.length > 0;
  }

  private verifyRecoveryKey(device: Pick<DeviceForPin, 'publicKey' | 'recoveryPublicKey'>): void {
    const daily = canonicalDevicePublicKey(device.publicKey ?? '');
    const recovery = canonicalDevicePublicKey(device.recoveryPublicKey ?? '');
    if (!daily || !recovery || daily === recovery) throw recoveryKeyInvalid();
  }

  private verifySession(device: DeviceForPin, expectedVersion?: number): void {
    if (device.lockedAt !== null) throw devicePinLocked();
    if (expectedVersion !== undefined && device.sessionVersion !== expectedVersion) throw deviceSessionRevoked();
  }

  private rejectPin(deviceId: UserDeviceId, failure: PinFailure): never {
    if (failure.lockedNow) this.devices.disconnect(deviceId, REVOKE_REASON.PIN_LOCKED, 'pin-locked');
    throw failure.error;
  }

  private async checkPin(tx: DrizzleTx, device: DeviceForPin, pin: string): Promise<PinVerdict> {
    if (device.lockedAt !== null) return { ok: false, error: devicePinLocked() };
    const pinOk = device.pinHash !== null && (await verifyPassword(device.pinHash, pin));
    if (pinOk) {
      await tx
        .update(UserDevices)
        .set({ PinFailedCount: 0, LastSeenAt: sql`now()` })
        .where(eq(UserDevices.Id, device.id));
      return { ok: true };
    }
    const failedCount = device.failedCount + 1;
    const lock = failedCount >= PIN_MAX_FAILURES;
    await tx
      .update(UserDevices)
      .set({ PinFailedCount: failedCount, ...(lock ? { PinLockedAt: sql`now()`, SessionVersion: NEXT_SESSION_VERSION } : {}) })
      .where(eq(UserDevices.Id, device.id));
    if (lock) await this.devices.revokeSessionsInTx(tx, device.id);
    const changes = { deviceId: device.id.toString(), failedCount };
    this.audit({ action: lock ? 'PIN_LOCKED' : 'PIN_LOGIN_FAILED', userId: device.userId, username: device.username, result: 2, changes });
    return { ok: false, error: lock ? devicePinLocked() : pinInvalid(PIN_MAX_FAILURES - failedCount), lockedNow: lock };
  }
}

async function lockDevicesInIdOrder(tx: DrizzleTx, deviceIds: UserDeviceId[]): Promise<void> {
  await tx
    .select({ id: UserDevices.Id })
    .from(UserDevices)
    .where(inArray(UserDevices.Id, deviceIds))
    .orderBy(asc(UserDevices.Id))
    .for('update');
}

async function lockDevice(tx: DrizzleTx, deviceId: UserDeviceId): Promise<DeviceForPin | undefined> {
  await lockAccountForDevice(tx, deviceId);
  const [row] = await tx
    .select({
      id: UserDevices.Id,
      userId: UserDevices.UserId,
      username: Users.Username,
      publicKey: UserDevices.PublicKey,
      recoveryPublicKey: UserDevices.RecoveryPublicKey,
      biometricPublicKey: UserDevices.BiometricPublicKey,
      biometricChallengeVersion: UserDevices.BiometricChallengeVersion,
      sessionVersion: UserDevices.SessionVersion,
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

async function lockAccountForDevice(tx: DrizzleTx, deviceId: UserDeviceId): Promise<void> {
  const [device] = await tx.select({ userId: UserDevices.UserId }).from(UserDevices).where(eq(UserDevices.Id, deviceId));
  if (device) await tx.select({ id: Users.Id }).from(Users).where(eq(Users.Id, device.userId)).for('no key update');
}
