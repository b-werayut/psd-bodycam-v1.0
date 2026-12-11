import type { TranslationKey } from '@/i18n/locales/th';
import type { Language } from '@/i18n/types';
import { formatDistance } from '@/lib/distance';
import { formatDuration } from '@/lib/duration';
import { formatDayMonth, formatDayMonthYear, formatTime } from '@/lib/time';
import type { RouteTimelineItem } from './history.api';
import { spansDays, spansYears, type HistoryWindow } from './historyRange';

export type TimelineView = {
  key: string;
  kind: 'stop' | 'gap';
  labelKey: TranslationKey;
  params: Record<string, string | number>;
  distance: { key: TranslationKey; params: { distance: string } } | null;
  noSignal: { key: TranslationKey; params: { duration: string } } | null;
  focus: [number, number];
  point: TimelinePoint | null;
};

export type TimelinePoint = { key: TranslationKey; params: Record<string, number>; lat: number; lng: number };

export type TimelineDates = 'none' | 'day' | 'year';

export function timelineDatesOf(window: HistoryWindow): TimelineDates {
  if (spansYears(window)) return 'year';
  return spansDays(window) ? 'day' : 'none';
}

export function dayLabel(iso: string, language: Language, withYear: boolean): string {
  return withYear ? formatDayMonthYear(iso, language) : formatDayMonth(iso, language);
}

export function distanceText(meters: number, approx: boolean, language: Language): string {
  const text = formatDistance(meters, language);
  return approx ? `≈ ${text}` : text;
}

export function timelineView(item: RouteTimelineItem, language: Language, dates: TimelineDates = 'none'): TimelineView {
  const clock = (iso: string) =>
    dates === 'none' ? formatTime(iso, language) : `${dayLabel(iso, language, dates === 'year')} ${formatTime(iso, language)}`;
  if (item.kind === 'stop') {
    const first = item.index === 1;
    return {
      key: `stop-${item.index}`,
      kind: 'stop',
      labelKey: 'tracking.history.stop',
      params: { index: item.index, from: clock(item.startAt), to: clock(item.endAt), duration: formatDuration(item.seconds, language) },
      distance:
        first && item.distanceFromPrevM === 0
          ? null
          : {
              key: first ? 'tracking.history.distanceFromStart' : 'tracking.history.distanceFromPrev',
              params: { distance: distanceText(item.distanceFromPrevM, item.distanceFromPrevApprox, language) },
            },
      noSignal:
        item.noSignalSeconds > 0
          ? { key: 'tracking.history.stopNoSignal', params: { duration: formatDuration(item.noSignalSeconds, language) } }
          : null,
      focus: [item.lat, item.lng],
      point: { key: 'tracking.history.stopTitle', params: { index: item.index }, lat: item.lat, lng: item.lng },
    };
  }
  return {
    key: `gap-${item.startAt}`,
    kind: 'gap',
    labelKey: 'tracking.history.gap',
    params: { from: clock(item.startAt), to: clock(item.endAt), duration: formatDuration(item.seconds, language) },
    distance: { key: 'tracking.history.gapDistance', params: { distance: distanceText(item.distanceM, true, language) } },
    noSignal: null,
    focus: [item.to.lat, item.to.lng],
    point: null,
  };
}
