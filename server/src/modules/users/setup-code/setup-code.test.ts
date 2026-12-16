import { describe, expect, it } from 'vitest';
import {
  formatSetupCode,
  generateSetupCode,
  normalizeSetupCode,
  passwordSetupState,
  SETUP_CODE_MAX_ATTEMPTS,
  SETUP_CODE_TTL_MS,
  setupCodeApplies,
} from './setup-code';

describe('setup code', () => {
  it('generates 8 chars from the unambiguous alphabet', () => {
    for (let i = 0; i < 200; i++) expect(generateSetupCode()).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
  });

  it('does not repeat itself', () => {
    expect(new Set(Array.from({ length: 50 }, generateSetupCode)).size).toBe(50);
  });

  it('formats as XXXX-XXXX', () => expect(formatSetupCode('ABCDEFGH')).toBe('ABCD-EFGH'));

  it.each([
    ['abcd-efgh', 'ABCDEFGH'],
    [' ABCD EFGH\n', 'ABCDEFGH'],
    ['ab-cd-ef-gh', 'ABCDEFGH'],
    ['\tabcd efgh ', 'ABCDEFGH'],
  ])('normalizes %j', (input, out) => expect(normalizeSetupCode(input)).toBe(out));

  it('round-trips a generated code through format and normalize', () => {
    const raw = generateSetupCode();
    expect(normalizeSetupCode(formatSetupCode(raw).toLowerCase())).toBe(raw);
  });

  it('lives 72 hours and allows 5 attempts', () => {
    expect(SETUP_CODE_TTL_MS).toBe(72 * 3_600_000);
    expect(SETUP_CODE_MAX_ATTEMPTS).toBe(5);
  });

  it('applies to web roles except SUPER_ADMIN', () => {
    expect(['ADMIN', 'OPERATOR', 'VIEWER'].map(setupCodeApplies)).toEqual([true, true, true]);
    expect(['SUPER_ADMIN', 'TEAM_LEADER', 'UNKNOWN'].map(setupCodeApplies)).toEqual([false, false, false]);
  });

  const now = new Date('2026-12-16T00:00:00Z');
  const later = new Date('2026-12-17T00:00:00Z');
  const earlier = new Date('2026-12-15T00:00:00Z');
  it.each([
    [{ hasPassword: true, codeExpiresAt: null }, 'set'],
    [{ hasPassword: true, codeExpiresAt: later }, 'pending'],
    [{ hasPassword: false, codeExpiresAt: later }, 'pending'],
    [{ hasPassword: false, codeExpiresAt: earlier }, 'expired'],
    [{ hasPassword: true, codeExpiresAt: earlier }, 'set'],
    [{ hasPassword: false, codeExpiresAt: null }, 'none'],
    [{ hasPassword: false, codeExpiresAt: now }, 'expired'],
  ] as const)('state of %j is %s', (input, state) => expect(passwordSetupState({ ...input, now })).toBe(state));
});
