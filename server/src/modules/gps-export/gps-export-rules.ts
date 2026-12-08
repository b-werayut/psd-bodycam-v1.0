import { AppException } from '../../common/errors/app-exception';
import { EXPORT_JOB_STATUS } from '../evidence-export/export-job-status';

export const GPS_EXPORT_STATUS = EXPORT_JOB_STATUS;
export const GPS_EXPORT_MAX_DEVICES = 30;
export const GPS_EXPORT_TTL_MS = 24 * 3_600_000;
export const GPS_EXPORT_KEEP_READY_PER_USER = 3;
export const EXCEL_MAX_DATA_ROWS = 1_048_575;
export const SUMMARY_SHEET_NAME = 'สรุป';

const BANGKOK_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 24 * 3_600_000;
const MAX_SHEET_NAME_LENGTH = 31;
const FALLBACK_SHEET_NAME = 'กล้อง';
const FORBIDDEN_SHEET_CHARS = '[]:*?/\\';
const ASCII_FILE_CHARS = /^[A-Za-z0-9._-]$/;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

function formatUtcDay(date: Date): string {
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function invalidRange(message: string): AppException {
  return new AppException(400, 'INVALID_RANGE', message);
}

function parseDay(value: string): Date | null {
  if (!DAY_PATTERN.test(value)) {
    return null;
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || formatUtcDay(date) !== value) {
    return null;
  }
  return date;
}

function displayDay(day: string): string {
  const [year, month, date] = day.split('-');
  return `${date}/${month}/${year}`;
}

export function bangkokToday(now: Date = new Date()): string {
  return formatUtcDay(new Date(now.getTime() + BANGKOK_OFFSET_MS));
}

export function earliestExportDay(now: Date = new Date()): string {
  const today = new Date(`${bangkokToday(now)}T00:00:00Z`);
  const year = today.getUTCFullYear();
  const monthIndex = today.getUTCMonth() - 3;
  const lastDayOfTarget = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const day = Math.min(today.getUTCDate(), lastDayOfTarget);
  return formatUtcDay(new Date(Date.UTC(year, monthIndex, day)));
}

export function parseExportDays(
  fromDate: string,
  toDate: string,
  now: Date = new Date(),
): { fromDate: string; toDate: string; startAt: Date; endAt: Date } {
  const from = parseDay(fromDate);
  const to = parseDay(toDate);
  if (!from || !to) {
    throw invalidRange('วันที่ไม่ถูกต้อง');
  }
  if (from.getTime() > to.getTime()) {
    throw invalidRange('วันเริ่มต้องไม่หลังวันสิ้นสุด');
  }
  if (toDate > bangkokToday(now)) {
    throw invalidRange('เลือกวันในอนาคตไม่ได้');
  }
  const earliest = earliestExportDay(now);
  if (fromDate < earliest) {
    throw invalidRange(`ย้อนหลังได้ไม่เกิน 3 เดือน (เริ่มได้ตั้งแต่ ${displayDay(earliest)})`);
  }
  return {
    fromDate,
    toDate,
    startAt: new Date(from.getTime() - BANGKOK_OFFSET_MS),
    endAt: new Date(to.getTime() + DAY_MS - BANGKOK_OFFSET_MS),
  };
}

function fitSheetName(text: string, maxLength: number): string {
  let kept = '';
  for (const char of Array.from(text)) {
    if (kept.length + char.length > maxLength) {
      break;
    }
    kept += char;
  }
  return kept.replace(/[\s']+$/, '');
}

export function createSheetNamer(reserved: readonly string[]): (wanted: string) => string {
  const used = new Set(reserved.map((name) => name.toLowerCase()));
  return (wanted: string): string => {
    const cleaned = Array.from(wanted)
      .filter((char) => !FORBIDDEN_SHEET_CHARS.includes(char))
      .join('')
      .trim()
      .replace(/^'+|'+$/g, '')
      .trim();
    const base = fitSheetName(cleaned === '' ? FALLBACK_SHEET_NAME : cleaned, MAX_SHEET_NAME_LENGTH);
    let candidate = base;
    for (let n = 2; used.has(candidate.toLowerCase()); n += 1) {
      const suffix = ` (${n})`;
      candidate = `${fitSheetName(base, MAX_SHEET_NAME_LENGTH - suffix.length)}${suffix}`;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  };
}

export function gpsExportFileName(input: {
  fromDate: string;
  toDate: string;
  deviceCodes: readonly string[];
}): string {
  const span = `${input.fromDate.replace(/-/g, '')}-${input.toDate.replace(/-/g, '')}`;
  if (input.deviceCodes.length === 1) {
    const code = Array.from(input.deviceCodes[0])
      .map((char) => (ASCII_FILE_CHARS.test(char) ? char : '-'))
      .join('')
      .replace(/-+/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '');
    if (code !== '') {
      return `gps-history_${code}_${span}.xlsx`;
    }
  }
  return `gps-history_${span}.xlsx`;
}

export function byDeviceCode(a: { code: string; deviceId: bigint }, b: { code: string; deviceId: bigint }): number {
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  return Number(a.deviceId - b.deviceId);
}

export function writeProgress(done: number, total: number): number {
  if (total <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(99, Math.floor((done / total) * 99)));
}
