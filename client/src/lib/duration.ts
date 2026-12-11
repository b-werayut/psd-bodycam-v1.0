import type { Language } from '@/i18n/types';
import { LOCALE_TAG } from './time';

const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;

type DurationUnit = 'day' | 'hour' | 'minute';

function unitText(value: number, unit: DurationUnit, locale: Language): string {
  return new Intl.NumberFormat(LOCALE_TAG[locale], { style: 'unit', unit, unitDisplay: 'short' }).format(value);
}

export function formatDuration(seconds: number, locale: Language): string {
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  const parts: [number, DurationUnit][] = [
    [Math.floor(totalMinutes / MINUTES_PER_DAY), 'day'],
    [Math.floor((totalMinutes % MINUTES_PER_DAY) / MINUTES_PER_HOUR), 'hour'],
    [totalMinutes % MINUTES_PER_HOUR, 'minute'],
  ];
  return parts
    .filter(([value]) => value > 0)
    .map(([value, unit]) => unitText(value, unit, locale))
    .join(' ');
}
