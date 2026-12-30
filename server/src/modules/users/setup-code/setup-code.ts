import { randomInt } from 'node:crypto';
import { isSuperAdmin, isTeamScoped, ROLE_CODES, type RoleCode } from '../../../common/auth/permission-catalog';

export const SETUP_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const SETUP_CODE_LENGTH = 8;
export const SETUP_CODE_TTL_MS = 72 * 3_600_000;
export const SETUP_CODE_MAX_ATTEMPTS = 5;

export const NO_SETUP_CODE = {
  SetupCodeHash: null,
  SetupCodeExpiresAt: null,
  SetupCodeAttempts: 0,
  SetupCodeRequestedAt: null,
} as const;

const GROUP = SETUP_CODE_LENGTH / 2;

export type PasswordSetupState = 'set' | 'pending' | 'expired' | 'none';

export function generateSetupCode(): string {
  return Array.from({ length: SETUP_CODE_LENGTH }, () => SETUP_CODE_ALPHABET[randomInt(SETUP_CODE_ALPHABET.length)]).join('');
}

export function formatSetupCode(raw: string): string {
  return `${raw.slice(0, GROUP)}-${raw.slice(GROUP)}`;
}

export function normalizeSetupCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

export function setupCodeApplies(roleCode: RoleCode): boolean {
  return !isSuperAdmin(roleCode) && !isTeamScoped(roleCode);
}

export function passwordSetupState(input: { hasPassword: boolean; codeExpiresAt: Date | null; now: Date }): PasswordSetupState {
  if (input.codeExpiresAt && input.codeExpiresAt.getTime() > input.now.getTime()) return 'pending';
  if (input.hasPassword) return 'set';
  return input.codeExpiresAt ? 'expired' : 'none';
}

export const SETUP_CODE_REQUEST_REPEAT_MS = 3_600_000;
export const SETUP_CODE_REQUEST_VISIBLE_MS = 7 * 24 * 3_600_000;

export type SetupCodeRequestSkip = 'unknown-user' | 'not-applicable' | 'inactive' | 'already-requested';

export type SetupCodeRequester = { roleCode: RoleCode; active: boolean; requestedAt: Date | null };

export function setupCodeRoles(): RoleCode[] {
  return ROLE_CODES.filter(setupCodeApplies);
}

export function visibleRequestedAt(requestedAt: Date | null, now: Date): Date | null {
  if (!requestedAt || now.getTime() - requestedAt.getTime() >= SETUP_CODE_REQUEST_VISIBLE_MS) return null;
  return requestedAt;
}

export function setupCodeRequestSkip(user: SetupCodeRequester | undefined, now: Date): SetupCodeRequestSkip | null {
  if (!user) return 'unknown-user';
  if (!setupCodeApplies(user.roleCode)) return 'not-applicable';
  if (!user.active) return 'inactive';
  if (user.requestedAt && now.getTime() - user.requestedAt.getTime() < SETUP_CODE_REQUEST_REPEAT_MS) return 'already-requested';
  return null;
}
