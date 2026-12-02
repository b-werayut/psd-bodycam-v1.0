export const SESSION_REVOCATION_NOTIFIER = Symbol('SESSION_REVOCATION_NOTIFIER');

export type SessionRevocation =
  | { scope: 'account'; reason: string }
  | { scope: 'device'; userDeviceId: string; reason: string };

export interface SessionRevocationNotifier {
  notify(userId: bigint, payload: SessionRevocation): void;
}

export const REVOKE_REASON = {
  SUSPENDED: 'ผู้ดูแลระงับการเข้าระบบของบัญชีนี้',
  PASSWORD_RESET: 'ผู้ดูแลตั้งรหัสผ่านใหม่ให้บัญชีนี้',
  DELETED: 'บัญชีนี้ถูกลบ',
  DEVICE: 'เครื่องนี้ถูกเพิกถอนแล้ว',
  LOGOUT: 'ออกจากระบบแล้ว',
} as const;
