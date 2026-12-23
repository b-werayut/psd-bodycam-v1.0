import { bangkokDateOf, dayWindowOf, shiftDay } from '@/features/tracking-history/historyRange';
import type { RecordingFile } from '../streaming/streaming.api';

export const RECORDING_MAX_DAYS_BACK = 30;
export const PLAYBACK_MAX_RANGE_HOURS = 36;

export type RecordingDateRange = { fromDay: string; toDay: string };

export type EvidenceRange = { from: string; to: string };

export function playableRecordingSegments(files: readonly RecordingFile[], range: EvidenceRange): RecordingFile[] {
  const segments = new Map<string, RecordingFile>();
  const maxDuration = PLAYBACK_MAX_RANGE_HOURS * 3_600_000;
  for (const file of files) {
    const from = Math.max(Date.parse(file.startAt), Date.parse(range.from));
    const to = Math.min(Date.parse(file.endAt), Date.parse(range.to));
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) continue;
    for (let start = from; start < to; start += maxDuration) {
      const end = Math.min(start + maxDuration, to);
      const startAt = new Date(start).toISOString();
      const endAt = new Date(end).toISOString();
      segments.set(`${startAt}|${endAt}`, { ...file, startAt, endAt, durationSeconds: (end - start) / 1000 });
    }
  }
  return [...segments.values()].sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
}

export function selectableDays(now: Date = new Date()): string[] {
  const today = bangkokDateOf(now);
  return Array.from({ length: RECORDING_MAX_DAYS_BACK }, (_, i) => shiftDay(today, -i));
}

export function isSelectableRecordingDateRange(dates: RecordingDateRange, now: Date): boolean {
  const days = selectableDays(now);
  return dates.fromDay <= dates.toDay && days.includes(dates.fromDay) && days.includes(dates.toDay);
}

export function dayRange(dateYmd: string, now: Date = new Date()): { from: string; to: string } {
  const window = dayWindowOf(dateYmd);
  return Date.parse(window.to) > now.getTime() ? { from: window.from, to: now.toISOString() } : window;
}


export function recordingRangePosition(
  file: { startAt: string; endAt: string },
  range: EvidenceRange,
): { left: number; width: number } | null {
  const origin = Date.parse(range.from);
  const duration = Date.parse(range.to) - origin;
  const start = Math.max(origin, Date.parse(file.startAt));
  const end = Math.min(Date.parse(range.to), Date.parse(file.endAt));
  if (!Number.isFinite(start) || !Number.isFinite(end) || duration <= 0 || end <= start) return null;
  return { left: ((start - origin) / duration) * 100, width: ((end - start) / duration) * 100 };
}

type TimelineClip = { file: RecordingFile; left: number; width: number };

type TimelineTarget = {
  left: number;
  right: number;
  clips: [TimelineClip, ...TimelineClip[]];
};

export function timelineTargets(files: readonly RecordingFile[], range: EvidenceRange, minPercent: number): TimelineTarget[] {
  const targets: TimelineTarget[] = [];
  for (const file of files) {
    const bar = recordingRangePosition(file, range);
    if (!bar) continue;
    const clip = { file, ...bar };
    const previous = targets[targets.length - 1];
    const width = Math.max(bar.width, minPercent);
    const left = Math.min(100 - width, Math.max(previous?.right ?? 0, bar.left - (width - bar.width) / 2));
    if (minPercent && previous && Math.min(left, bar.left) < previous.right) {
      previous.right = Math.max(previous.right, bar.left + bar.width);
      previous.clips.push(clip);
    } else {
      const start = minPercent ? left : bar.left;
      targets.push({ left: start, right: start + width, clips: [clip] });
    }
  }
  return targets;
}

export function recordingDatesFromParams(params: URLSearchParams, now: Date): RecordingDateRange | null {
  let fromDay = params.get('fromDate') ?? '', toDay = params.get('toDate') ?? '';
  if (!params.has('fromDate') && !params.has('toDate')) {
    const date = params.get('date');
    if (date) fromDay = toDay = date;
    else {
      const from = Date.parse(params.get('from') ?? '');
      const to = Date.parse(params.get('to') ?? '');
      if (!Number.isFinite(from)) return null;
      if (Number.isFinite(to) && to <= from) return null;
      fromDay = bangkokDateOf(new Date(from));
      toDay = Number.isFinite(to) ? bangkokDateOf(new Date(to - 1)) : fromDay;
    }
  }
  return isSelectableRecordingDateRange({ fromDay, toDay }, now) ? { fromDay, toDay } : null;
}

export function recordingDateRange(dates: RecordingDateRange, now: Date): EvidenceRange {
  return { from: dayRange(dates.fromDay, now).from, to: dayRange(dates.toDay, now).to };
}

const pad = (n: number) => String(n).padStart(2, '0');
const BANGKOK_OFFSET_MS = 7 * 3_600_000;

export function bangkokLocalInput(at: Date | string): string {
  const date = typeof at === 'string' ? new Date(at) : at;
  const t = new Date(date.getTime() + BANGKOK_OFFSET_MS);
  return (
    `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}` +
    `T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}`
  );
}

export function formatDuration(seconds: number | null): string {
  if (seconds == null || seconds <= 0) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${m}:${pad(s)}`;
}
