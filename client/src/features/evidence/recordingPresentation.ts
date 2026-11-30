import { bangkokDateOf } from '@/features/tracking-history/historyRange';
import type { Language } from '@/i18n/types';
import { formatDayMonth, formatDayMonthYear, formatTime } from '@/lib/time';
import type { RecordingFile } from '../streaming/streaming.api';

export function recordingClock(file: Pick<RecordingFile, 'startAt' | 'endAt'>, language: Language, { includeDate = false }: { includeDate?: boolean } = {}): string {
  const crosses = bangkokDateOf(new Date(file.startAt)) !== bangkokDateOf(new Date(file.endAt));
  const point = (iso: string) =>
    crosses || includeDate ? `${formatDayMonth(iso, language)} ${formatTime(iso, language, { seconds: true })}` : formatTime(iso, language, { seconds: true });
  return `${point(file.startAt)} – ${point(file.endAt)}`;
}

export function recordingDateLabel(file: Pick<RecordingFile, 'startAt' | 'endAt'>, language: Language): string {
  const start = formatDayMonthYear(file.startAt, language);
  return bangkokDateOf(new Date(file.startAt)) === bangkokDateOf(new Date(file.endAt))
    ? start : `${start} – ${formatDayMonthYear(file.endAt, language)}`;
}
