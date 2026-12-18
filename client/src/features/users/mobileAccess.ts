import type { StatusTone } from '@/components/command-center';
import type { TranslationKey } from '@/i18n/locales/th';
import type { MobileAccessView } from './users.api';

export type MobileAccessBadge = {
  tone: Extract<StatusTone, 'success' | 'neutral' | 'warning' | 'info'>;
  key: TranslationKey;
  at?: string;
  count?: number;
};

export function mobileAccessBadges(view: MobileAccessView | null): MobileAccessBadge[] {
  if (!view) return [];
  if (view.state === 'unbound') return [{ tone: 'neutral', key: 'users.mobile.unbound' }];
  if (view.state === 'pending') return [{ tone: 'warning', key: 'users.mobile.pending' }];
  const badges: MobileAccessBadge[] = [{ tone: 'success', key: 'users.mobile.active', count: view.boundDeviceCount }];
  if (view.lastBoundAt) badges.push({ tone: 'info', key: 'users.mobile.lastBound', at: view.lastBoundAt });
  return badges;
}
