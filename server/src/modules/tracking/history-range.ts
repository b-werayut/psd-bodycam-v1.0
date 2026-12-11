import { AppException } from '../../common/errors/app-exception';

export const HISTORY_MAX_RANGE_DAYS = 35;
const HISTORY_MAX_RANGE_MS = HISTORY_MAX_RANGE_DAYS * 24 * 3_600_000;
const FUTURE_SKEW_MS = 5 * 60_000;

const invalid = (message: string) => new AppException(400, 'INVALID_RANGE', message);

export function parseTimeRange(fromRaw: string, toRaw: string): { from: Date; to: Date } {
  const from = new Date(fromRaw);
  const to = new Date(toRaw);
  if (!fromRaw || !toRaw || Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw invalid('ช่วงเวลาไม่ถูกต้อง');
  }
  if (to.getTime() <= from.getTime()) throw invalid('เวลาสิ้นสุดต้องมากกว่าเวลาเริ่ม');
  return { from, to };
}

export function parseHistoryRange(fromRaw: string, toRaw: string, now: Date = new Date()): { from: Date; to: Date } {
  const { from, to } = parseTimeRange(fromRaw, toRaw);
  if (to.getTime() - from.getTime() > HISTORY_MAX_RANGE_MS) {
    throw invalid(`ดูเส้นทางบนแผนที่ได้ครั้งละไม่เกิน ${HISTORY_MAX_RANGE_DAYS} วัน ช่วงที่ยาวกว่านี้ใช้ Export Excel`);
  }
  if (from.getTime() > now.getTime() + FUTURE_SKEW_MS) throw invalid('ดูประวัติของเวลาในอนาคตไม่ได้');
  return { from, to };
}
