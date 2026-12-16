import { randomInt } from 'node:crypto';
import { openUrl, sealUrl } from '../../streaming/url-seal';

export const AUTH_CODE_PURPOSE = { ACTIVATION: 1, PASSWORD_RESET: 2 } as const;

export const AUTH_CODE_STATUS = {
  PENDING_APPROVAL: 1,
  CODE_SENT: 2,
  USED: 3,
  EXPIRED: 4,
  REJECTED: 5,
  SUPERSEDED: 6,
} as const;

export type AuthCodePurpose = (typeof AUTH_CODE_PURPOSE)[keyof typeof AUTH_CODE_PURPOSE];

const CODE_SPACE = 10_000;
const CODE_DIGITS = 4;

export function generateAuthCode(): string {
  return randomInt(0, CODE_SPACE).toString().padStart(CODE_DIGITS, '0');
}

const SEAL_PURPOSE = 'auth-code';

export function sealAuthCode(code: string, key: Buffer): string {
  return sealUrl(code, key, SEAL_PURPOSE);
}

export function openAuthCode(sealed: string, key: Buffer): string | null {
  try {
    return openUrl(sealed, key, SEAL_PURPOSE);
  } catch {
    return null;
  }
}
