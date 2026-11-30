import { bangkokDateOf, dayWindowOf, shiftDay } from '@/features/tracking-history/historyRange';
import type { TranslationKey } from '@/i18n/locales/th';
import type { RecordingFile } from '../streaming/streaming.api';

export const RECORDING_MAX_DAYS_BACK = 30;
export const PLAYBACK_MAX_RANGE_HOURS = 36;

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

export function validateRecordingSearchRange(range: EvidenceRange, now: Date): TranslationKey | null {
  if (!range.from || !range.to) return 'evidence.errorRangeRequired';
  const from = Date.parse(range.from);
  const to = Date.parse(range.to);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 'evidence.errorRangeInvalid';
  if (to <= from) return 'evidence.errorRangeOrder';
  const oldest = shiftDay(bangkokDateOf(now), -(RECORDING_MAX_DAYS_BACK - 1));
  if (from < Date.parse(dayWindowOf(oldest).from)) return 'evidence.errorSearchTooOld';
  if (to > now.getTime()) return 'evidence.errorRangeFuture';
  return null;
}

export function recordingSearchRangeFromParams(params: URLSearchParams, now: Date): EvidenceRange {
  const range = { from: params.get('from') ?? '', to: params.get('to') ?? '' };
  if (validateRecordingSearchRange(range, now) === null) {
    return { from: new Date(range.from).toISOString(), to: new Date(range.to).toISOString() };
  }
  const days = selectableDays(now);
  const date = params.get('date') ?? '';
  return dayRange(days.includes(date) ? date : bangkokDateOf(now), now);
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

export function fromBangkokLocalInput(value: string): string {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2})?(?:\.\d{1,3})?$/.exec(value);
  if (!m) return '';
  const at = new Date(`${m[1]}${m[2] ?? ':00'}+07:00`);
  return Number.isNaN(at.getTime()) ? '' : at.toISOString();
}

export function formatDuration(seconds: number | null): string {
  if (seconds == null || seconds <= 0) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${m}:${pad(s)}`;
}
