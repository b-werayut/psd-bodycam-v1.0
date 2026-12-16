const THAI_COUNTRY_PREFIX = '66';
const INTERNATIONAL_MOBILE_LENGTH = 11;

export function normalizePhone(raw: string | null): string | null {
  const digits = (raw ?? '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith(THAI_COUNTRY_PREFIX) && digits.length === INTERNATIONAL_MOBILE_LENGTH) {
    return `0${digits.slice(THAI_COUNTRY_PREFIX.length)}`;
  }
  return digits;
}

export function phonesMatch(stored: string | null, given: string): boolean {
  const a = normalizePhone(stored);
  return a !== null && a === normalizePhone(given);
}

const VISIBLE_DIGITS = 3;

export function maskPhone(raw: string | null): string | null {
  const digits = normalizePhone(raw);
  if (digits === null) return null;
  if (digits.length < VISIBLE_DIGITS * 2) return 'xxxx';
  return `${digits.slice(0, VISIBLE_DIGITS)}xxxx${digits.slice(-VISIBLE_DIGITS)}`;
}
