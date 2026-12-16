import { describe, expect, it } from 'vitest';

import { revokedNoticeKey, shouldSignOutWeb } from './sessionRevoked';

describe('revokedNoticeKey', () => {
  it('picks the password-changed notice from the code', () => {
    expect(revokedNoticeKey({ scope: 'account', reason: 'x', code: 'password-changed' })).toBe('auth.passwordChanged');
  });

  it('picks the password-setup notice from the code', () => {
    expect(revokedNoticeKey({ scope: 'account', reason: 'x', code: 'password-setup' })).toBe('auth.passwordSetup');
  });

  it('keeps the revoked notice for other reasons', () => {
    expect(revokedNoticeKey({ scope: 'account', reason: 'x' })).toBe('auth.sessionRevoked');
    expect(revokedNoticeKey(null)).toBe('auth.sessionRevoked');
  });
});

describe('shouldSignOutWeb', () => {
  it('scope account -> ออกจากระบบ', () => {
    expect(shouldSignOutWeb({ scope: 'account', deviceId: null })).toBe(true);
  });

  it('**scope device -> ไม่ออก** — เว็บอยู่ห้องเดียวกับมือถือ ถอนมือถือแล้วเว็บต้องไม่เด้งตาม', () => {
    expect(shouldSignOutWeb({ scope: 'device', deviceId: 'dev-a' })).toBe(false);
  });

  it('payload รุ่นเก่าที่ไม่มี scope -> ไม่ออก (ยังหลุดตอน refresh รอบถัดไปอยู่ดี)', () => {
    expect(shouldSignOutWeb({ deviceId: 'dev-a', reason: 'by-admin' })).toBe(false);
  });

  it('payload ที่ไม่ใช่ object -> ไม่ออก', () => {
    expect(shouldSignOutWeb(null)).toBe(false);
    expect(shouldSignOutWeb(undefined)).toBe(false);
    expect(shouldSignOutWeb('account')).toBe(false);
  });

  it('scope ที่ไม่รู้จัก -> ไม่ออก', () => {
    expect(shouldSignOutWeb({ scope: 'company' })).toBe(false);
  });
});
