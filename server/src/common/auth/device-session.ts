import { and, eq, isNotNull } from 'drizzle-orm';
import type { DrizzleExecutor } from '../../db/db.types';
import { UserDevices, Users } from '../../db/schema';
import { USER_STATUS } from '../../modules/auth/lockout';
import { AppException } from '../errors/app-exception';
import type { UserDeviceId, UserId } from '../../db/ids';

export const devicePinLocked = () =>
  new AppException(423, 'DEVICE_PIN_LOCKED', 'ใส่ PIN ผิดหลายครั้ง เครื่องถูกล็อก เข้าสู่ระบบด้วยรหัสผ่านหรือตั้ง PIN ใหม่');
export const deviceSessionRevoked = () =>
  new AppException(401, 'DEVICE_SESSION_REVOKED', 'session ของเครื่องนี้ถูกยกเลิก กรุณาเปิดแอปด้วย PIN หรือ biometric อีกครั้ง');

export type DeviceSessionState = { kind: 'active'; version: number } | { kind: 'locked' | 'stale' | 'revoked' };

export async function deviceSessionState(
  executor: DrizzleExecutor, userId: UserId, userDeviceId: UserDeviceId, expectedVersion?: number, lock = false,
): Promise<DeviceSessionState> {
  const query = executor
    .select({ version: UserDevices.SessionVersion, lockedAt: UserDevices.PinLockedAt })
    .from(UserDevices)
    .innerJoin(Users, eq(Users.Id, UserDevices.UserId))
    .where(
      and(
        eq(UserDevices.Id, userDeviceId),
        eq(UserDevices.UserId, userId),
        eq(UserDevices.IsRevoked, false),
        isNotNull(UserDevices.BoundAt),
        eq(Users.Status, USER_STATUS.ACTIVE),
        eq(Users.IsDeleted, false),
      ),
    )
    .limit(1);
  const [device] = await (lock ? query.for('update', { of: UserDevices }) : query);
  if (!device) return { kind: 'revoked' };
  if (device.lockedAt !== null) return { kind: 'locked' };
  if (expectedVersion !== undefined && expectedVersion !== device.version) return { kind: 'stale' };
  return { kind: 'active', version: device.version };
}

export async function deviceSessionActive(executor: DrizzleExecutor, userId: UserId, userDeviceId: UserDeviceId, version?: number): Promise<boolean> {
  return (await deviceSessionState(executor, userId, userDeviceId, version)).kind === 'active';
}
