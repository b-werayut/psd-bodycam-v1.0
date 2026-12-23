import { ROLE_CODES, type RoleCode } from '../../../common/auth/permission-catalog';
import { describe, expect, it } from 'vitest';
import {
  formatSetupCode,
  generateSetupCode,
  normalizeSetupCode,
  passwordSetupState,
  SETUP_CODE_MAX_ATTEMPTS,
  SETUP_CODE_TTL_MS,
  SETUP_CODE_REQUEST_REPEAT_MS,
  SETUP_CODE_REQUEST_VISIBLE_MS,
  setupCodeApplies,
  setupCodeRequestSkip,
  setupCodeRoles,
  visibleRequestedAt,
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
    expect(ROLE_CODES.filter(setupCodeApplies)).toEqual(['ADMIN', 'OPERATOR', 'VIEWER']);
    expect(setupCodeApplies('UNKNOWN' as RoleCode)).toBe(false);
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

describe('setup code request', () => {
  const now = new Date('2026-12-17T10:00:00Z');
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const web = { roleCode: 'OPERATOR' as const, active: true, requestedAt: null };

  it('lists the web roles a request applies to', () => expect(setupCodeRoles()).toEqual(['ADMIN', 'OPERATOR', 'VIEWER']));

  it.each([
    [undefined, 'unknown-user'],
    [{ ...web, roleCode: 'SUPER_ADMIN' }, 'not-applicable'],
    [{ ...web, roleCode: 'TEAM_LEADER' }, 'not-applicable'],
    [{ ...web, active: false }, 'inactive'],
    [{ ...web, requestedAt: ago(SETUP_CODE_REQUEST_REPEAT_MS - 1) }, 'already-requested'],
    [{ ...web, requestedAt: ago(SETUP_CODE_REQUEST_REPEAT_MS) }, null],
    [web, null],
  ] as const)('skip of %j is %s', (user, skip) => expect(setupCodeRequestSkip(user, now)).toBe(skip));

  it('shows a request for 7 days', () => {
    expect(visibleRequestedAt(null, now)).toBeNull();
    expect(visibleRequestedAt(ago(SETUP_CODE_REQUEST_VISIBLE_MS - 1), now)).toEqual(ago(SETUP_CODE_REQUEST_VISIBLE_MS - 1));
    expect(visibleRequestedAt(ago(SETUP_CODE_REQUEST_VISIBLE_MS), now)).toBeNull();
  });
});
