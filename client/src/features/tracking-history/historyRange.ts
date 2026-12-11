
export const HISTORY_PATH = '/tracking/history';
export const HISTORY_MAX_DAYS = 35;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const HISTORY_MAX_MS = HISTORY_MAX_DAYS * DAY_MS;
const BANGKOK_OFFSET_MS = 7 * HOUR_MS;

export type HistoryQuery = { deviceId: string | null; from: string; to: string };
export type HistoryWindow = { from: string; to: string };
export type RangeFields = { startDate: string; startTime: string; endDate: string; endTime: string };
export type RangeProblem = 'incomplete' | 'endBeforeStart' | 'tooLong' | 'future';

const pad = (n: number) => String(n).padStart(2, '0');

export function bangkokDateOf(date: Date): string {
  const shifted = new Date(date.getTime() + BANGKOK_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}

export function bangkokTimeOf(date: Date): string {
  const shifted = new Date(date.getTime() + BANGKOK_OFFSET_MS);
  const hm = `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
  return shifted.getUTCSeconds() ? `${hm}:${pad(shifted.getUTCSeconds())}` : hm;
}

export function bangkokInstant(dateYmd: string, timeHm: string): string | null {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateYmd);
  const time = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(timeHm);
  if (!date || !time) return null;
  const year = Number(date[1]);
  const month = Number(date[2]);
  const day = Number(date[3]);
  const hour = Number(time[1]);
  const minute = Number(time[2]);
  const second = Number(time[3] ?? 0);
  if (hour > 23 || minute > 59 || second > 59) return null;
  const wall = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (wall.getUTCFullYear() !== year || wall.getUTCMonth() !== month - 1 || wall.getUTCDate() !== day) return null;
  return new Date(wall.getTime() - BANGKOK_OFFSET_MS).toISOString();
}

export function rangeFieldsOf(window: HistoryWindow): RangeFields {
  const from = new Date(window.from);
  const to = new Date(window.to);
  return { startDate: bangkokDateOf(from), startTime: bangkokTimeOf(from), endDate: bangkokDateOf(to), endTime: bangkokTimeOf(to) };
}

export function windowOfFields(fields: RangeFields): HistoryWindow | null {
  const from = bangkokInstant(fields.startDate, fields.startTime);
  const to = bangkokInstant(fields.endDate, fields.endTime);
  return from && to ? { from, to } : null;
}

export function rangeProblem(window: HistoryWindow | null, now: Date = new Date()): RangeProblem | null {
  if (!window) return 'incomplete';
  const from = Date.parse(window.from);
  const to = Date.parse(window.to);
  if (to <= from) return 'endBeforeStart';
  if (to - from > HISTORY_MAX_MS) return 'tooLong';
  if (from > now.getTime()) return 'future';
  return null;
}

export function problemField(problem: RangeProblem, fields: RangeFields): 'start' | 'end' {
  if (problem === 'future') return 'start';
  if (problem === 'incomplete') return bangkokInstant(fields.startDate, fields.startTime) ? 'end' : 'start';
  return 'end';
}

export function historyEndLimit(startAt: string, now: Date = new Date()): Date {
  return new Date(Math.min(now.getTime(), Date.parse(startAt) + HISTORY_MAX_MS));
}

export function shiftWindow(window: HistoryWindow, days: number): HistoryWindow {
  const by = days * DAY_MS;
  return {
    from: new Date(Date.parse(window.from) + by).toISOString(),
    to: new Date(Date.parse(window.to) + by).toISOString(),
  };
}

export function spansDays(window: HistoryWindow): boolean {
  return bangkokDateOf(new Date(window.from)) !== bangkokDateOf(new Date(Date.parse(window.to) - 1));
}

const bangkokYearOf = (date: Date) => bangkokDateOf(date).slice(0, 4);

export function spansYears(window: HistoryWindow): boolean {
  return bangkokYearOf(new Date(window.from)) !== bangkokYearOf(new Date(Date.parse(window.to) - 1));
}

function startOfDay(dateYmd: string): number {
  const [y = NaN, m = NaN, d = NaN] = dateYmd.split('-').map(Number);
  return Date.UTC(y, m - 1, d) - BANGKOK_OFFSET_MS;
}

export function dayWindowOf(dateYmd: string): { from: string; to: string } {
  const start = startOfDay(dateYmd);
  return { from: new Date(start).toISOString(), to: new Date(start + DAY_MS).toISOString() };
}

export function shiftDay(dateYmd: string, days: number): string {
  return bangkokDateOf(new Date(startOfDay(dateYmd) + days * DAY_MS));
}

export function isFutureDay(dateYmd: string, now: Date = new Date()): boolean {
  return startOfDay(dateYmd) > now.getTime();
}

export function parseHistoryQuery(params: URLSearchParams, now: Date = new Date()): HistoryQuery {
  const deviceId = params.get('deviceId')?.trim() || null;
  const from = Date.parse(params.get('from') ?? '');
  const to = Date.parse(params.get('to') ?? '');
  const valid =
    !Number.isNaN(from) && !Number.isNaN(to) && to > from && to - from <= HISTORY_MAX_MS && from <= now.getTime();
  return valid
    ? { deviceId, from: new Date(from).toISOString(), to: new Date(to).toISOString() }
    : { deviceId, ...dayWindowOf(bangkokDateOf(now)) };
}

export function historySearch(query: HistoryQuery): string {
  const params = new URLSearchParams();
  if (query.deviceId) params.set('deviceId', query.deviceId);
  params.set('from', query.from);
  params.set('to', query.to);
  return params.toString();
}

const floorSecond = (ms: number) => Math.floor(ms / 1000) * 1000;
const ceilSecond = (ms: number) => Math.ceil(ms / 1000) * 1000;

type WorkPeriod = { startAt: string; endAt?: string | null | undefined; lastFixAt?: string | null | undefined };

function workPeriodWindow(period: WorkPeriod, now: Date): HistoryWindow {
  const workStart = Date.parse(period.startAt);
  const workEnd = floorSecond(period.endAt ? Math.min(Date.parse(period.endAt), now.getTime()) : now.getTime());
  const tailEndingAt = (end: number) => ({
    from: new Date(floorSecond(Math.max(workStart, end - HISTORY_MAX_MS))).toISOString(),
    to: new Date(end).toISOString(),
  });
  const tail = tailEndingAt(workEnd);
  const lastFix = period.lastFixAt ? Date.parse(period.lastFixAt) : Number.NaN;
  return lastFix < Date.parse(tail.from)
    ? tailEndingAt(Math.max(ceilSecond(lastFix), floorSecond(workStart) + 1000))
    : tail;
}

export function historyHref(input: { deviceId: string; now?: Date | undefined } & Partial<WorkPeriod>): string {
  const now = input.now ?? new Date();
  const window = input.startAt
    ? workPeriodWindow({ startAt: input.startAt, endAt: input.endAt, lastFixAt: input.lastFixAt }, now)
    : dayWindowOf(bangkokDateOf(now));
  return `${HISTORY_PATH}?${historySearch({ deviceId: input.deviceId, ...window })}`;
}

export async function latestRouteHref(
  target: { deviceId: string; startAt: string; endAt: string | null },
  lastFixAt: (from: string, to: string) => Promise<string | null>,
  now: Date = new Date(),
): Promise<string> {
  const plain = historyHref({ ...target, now });
  const end = target.endAt ? Math.min(Date.parse(target.endAt), now.getTime()) : now.getTime();
  if (end - Date.parse(target.startAt) <= HISTORY_MAX_MS) return plain;
  try {
    return historyHref({ ...target, now, lastFixAt: await lastFixAt(target.startAt, new Date(end).toISOString()) });
  } catch {
    return plain;
  }
}
