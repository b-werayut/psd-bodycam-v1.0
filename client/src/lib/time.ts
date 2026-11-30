import type { Language } from '@/i18n/types';

export const DISPLAY_TIME_ZONE = 'Asia/Bangkok';

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const LOCALE_TAG: Record<Language, string> = { th: 'th-TH', en: 'en-GB' };

const toDate = (value: string | Date): Date => (typeof value === 'string' ? new Date(value) : value);

export function formatDateTime(
  value: string | Date,
  locale: Language,
  options: { seconds?: boolean } = {},
): string {
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return typeof value === 'string' ? value : '';
  return new Intl.DateTimeFormat(LOCALE_TAG[locale], {
    timeZone: DISPLAY_TIME_ZONE,
    dateStyle: 'short',
    timeStyle: options.seconds ? 'medium' : 'short',
  }).format(date);
}

export function formatTime(value: string | Date, locale: Language, options: { seconds?: boolean } = {}): string {
  return new Intl.DateTimeFormat(LOCALE_TAG[locale], {
    timeZone: DISPLAY_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: options.seconds ? '2-digit' : undefined,
    hour12: false,
  }).format(toDate(value));
}

export function formatDayMonth(value: string | Date, locale: Language): string {
  return new Intl.DateTimeFormat(LOCALE_TAG[locale], {
    timeZone: DISPLAY_TIME_ZONE,
    day: 'numeric',
    month: 'short',
  }).format(toDate(value));
}

export function formatDayMonthYear(value: string | Date, locale: Language): string {
  return new Intl.DateTimeFormat(LOCALE_TAG[locale], {
    timeZone: DISPLAY_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(toDate(value));
}

export function dayBoundsBangkok(dateYmd: string): { from: string; to: string } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateYmd);
  if (!match) throw new RangeError(`Invalid date (expected yyyy-MM-dd): ${dateYmd}`);
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const utcMidnight = Date.UTC(year, month - 1, day);
  const check = new Date(utcMidnight);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new RangeError(`Invalid date: ${dateYmd}`);
  }
  const start = utcMidnight - BANGKOK_OFFSET_MS;
  return {
    from: new Date(start).toISOString(),
    to: new Date(start + DAY_MS - 1).toISOString(),
  };
}
