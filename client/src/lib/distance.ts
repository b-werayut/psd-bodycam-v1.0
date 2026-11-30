import type { Language } from '@/i18n/types';
import { LOCALE_TAG } from './time';

export function formatDistance(meters: number, locale: Language): string {
  const rounded = Math.round(meters);
  const [value, unit] = rounded < 1000 ? [rounded, 'meter'] : [rounded / 1000, 'kilometer'];
  return new Intl.NumberFormat(LOCALE_TAG[locale], {
    style: 'unit',
    unit,
    unitDisplay: 'short',
    maximumFractionDigits: unit === 'meter' ? 0 : 1,
  }).format(value);
}
