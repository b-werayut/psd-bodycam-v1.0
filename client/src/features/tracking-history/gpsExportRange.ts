import { bangkokDateOf, bangkokInstant, bangkokTimeOf, dayWindowOf, type HistoryWindow } from './historyRange';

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

export function earliestExportStart(now: Date): Date {
  const earliestDay = Date.parse(dayWindowOf(earliestExportDay(now)).from);
  // GPS partitions use UTC months. On the first day, the partition cutoff can be later than Bangkok midnight.
  const partitionCutoff = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 1);
  return new Date(Math.max(earliestDay, partitionCutoff));
}

export function exportWallTime(date: Date): string {
  return `${bangkokDateOf(date)}T${bangkokTimeOf(date).slice(0, 5)}`;
}

type ExportFields = { start: string; end: string };

export function initialExportRange(range: HistoryWindow | null, now = new Date()): ExportFields {
  const earliest = earliestExportStart(now).getTime();
  const latest = Math.floor(now.getTime() / 60_000) * 60_000;
  if (range) {
    const start = Math.max(earliest, Math.floor(Date.parse(range.from) / 60_000) * 60_000);
    const end = Math.min(latest, Math.floor(Date.parse(range.to) / 60_000) * 60_000);
    if (start < end) return { start: exportWallTime(new Date(start)), end: exportWallTime(new Date(end)) };
  }
  return { start: '', end: '' };
}

function instantOf(wallTime: string): string | null {
  const [day = '', time = ''] = wallTime.split('T');
  return bangkokInstant(day, time.replace(/\.0+$/, ''));
}

export function validateExportRange(fields: ExportFields, earliest: Date, now: Date) {
  const startAt = instantOf(fields.start);
  const endAt = instantOf(fields.end);
  if (!startAt) return { field: 'start', error: 'startRequired' } as const;
  if (!endAt) return { field: 'end', error: 'endRequired' } as const;
  const start = Date.parse(startAt);
  const end = Date.parse(endAt);
  if (start < earliest.getTime()) return { field: 'start', error: 'outsideRetention' } as const;
  if (start > now.getTime()) return { field: 'start', error: 'future' } as const;
  if (end > now.getTime()) return { field: 'end', error: 'future' } as const;
  if (end <= start) return { field: 'end', error: 'endBeforeStart' } as const;
  return { startAt, endAt };
}
