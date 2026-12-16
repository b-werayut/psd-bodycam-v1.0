import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AUTH_CODE_PURPOSE, AUTH_CODE_STATUS, generateAuthCode, openAuthCode, sealAuthCode } from './auth-code';

describe('generateAuthCode', () => {
  it('always gives four digits', () => {
    for (let i = 0; i < 1000; i++) expect(generateAuthCode()).toMatch(/^\d{4}$/);
  });

  it('pads small numbers with zeros', () => {
    const seen = new Set(Array.from({ length: 5000 }, generateAuthCode));
    expect([...seen].some((code) => code.startsWith('0'))).toBe(true);
  });
});

describe('auth code enums', () => {
  it('match the CHECK constraints of AuthCodeRequests', () => {
    expect(AUTH_CODE_PURPOSE).toEqual({ ACTIVATION: 1, PASSWORD_RESET: 2 });
    expect(AUTH_CODE_STATUS).toEqual({ PENDING_APPROVAL: 1, CODE_SENT: 2, USED: 3, EXPIRED: 4, REJECTED: 5, SUPERSEDED: 6 });
  });
});

describe('sealed auth code', () => {
  const key = randomBytes(32);

  it('opens to the code it sealed', () => {
    expect(openAuthCode(sealAuthCode('0427', key), key)).toBe('0427');
  });

  it('is null for another key or garbage', () => {
    expect(openAuthCode(sealAuthCode('0427', randomBytes(32)), key)).toBeNull();
    expect(openAuthCode('garbage', key)).toBeNull();
  });
});
