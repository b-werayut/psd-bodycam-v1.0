import type { UserId } from '../../db/ids';

export const SESSION_REVOCATION_NOTIFIER = Symbol('SESSION_REVOCATION_NOTIFIER');

export type SessionRevocation =
  | { scope: 'account'; reason: string; code?: 'password-changed' | 'password-setup' | 'sso-disabled'; ssoVersion?: number }
  | { scope: 'device'; userDeviceId: string; reason: string; code?: 'pin-locked' | 'device-rebound' };

export interface SessionRevocationNotifier {
  notify(userId: UserId, payload: SessionRevocation): void;
}

export const REVOKE_REASON = {
  SUSPENDED: 'ผู้ดูแลระงับการเข้าระบบของบัญชีนี้',
  SSO_DISABLED: 'ผู้ดูแลปิดการเข้าสู่ระบบผ่าน Microsoft ของบัญชีนี้',
  SSO_ACCOUNT_CHANGED: 'ผู้ดูแลเปลี่ยนบัญชี Microsoft ของบัญชีนี้',
  PASSWORD_RESET: 'ผู้ดูแลตั้งรหัสผ่านใหม่ให้บัญชีนี้',
  SETUP_PASSWORD: 'ตั้งรหัสผ่านใหม่ด้วยรหัสตั้งค่าแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่',
  CHANGE_PASSWORD: 'เปลี่ยนรหัสผ่านแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่',
  ACCESS_RESET: 'ผู้ดูแลรีเซ็ตการเข้าใช้ของบัญชีนี้',
  ROLE_CHANGED: 'ผู้ดูแลเปลี่ยนบทบาทของบัญชีนี้',
  DELETED: 'บัญชีนี้ถูกลบ',
  DEVICE: 'เครื่องนี้ถูกเพิกถอนแล้ว',
  DEVICE_BY_ADMIN: 'ผู้ดูแลยกเลิกเครื่องนี้แล้ว',
  PIN_LOCKED: 'ใส่ PIN ผิดครบ 5 ครั้ง เครื่องถูกล็อก',
  DEVICE_REBOUND: 'เครื่องนี้ได้รับการผูกใหม่แล้ว',
  LOGOUT: 'ออกจากระบบแล้ว',
} as const;
