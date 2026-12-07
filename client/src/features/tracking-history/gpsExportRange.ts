import { bangkokDateOf } from './historyRange';

const pad = (n: number) => String(n).padStart(2, '0');

export function bangkokToday(now: Date = new Date()): string {
  return bangkokDateOf(now);
}

export function earliestExportDay(now: Date = new Date()): string {
  const [year = NaN, month = NaN, day = NaN] = bangkokToday(now).split('-').map(Number);
  const monthIndex = month - 1 - 3;
  const lastDayOfTarget = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const target = new Date(Date.UTC(year, monthIndex, Math.min(day, lastDayOfTarget)));
  return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(target.getUTCDate())}`;
}

export function initialExportRange(
  fromDate: string | null,
  toDate: string | null,
  now: Date = new Date(),
): { fromDate: string; toDate: string } {
  const today = bangkokToday(now);
  const earliest = earliestExportDay(now);
  if (!fromDate || !toDate || toDate < earliest || fromDate > today) return { fromDate: today, toDate: today };
  return { fromDate: fromDate < earliest ? earliest : fromDate, toDate: toDate > today ? today : toDate };
}
