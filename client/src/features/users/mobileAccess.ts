import type { StatusTone } from '@/components/command-center';
import type { TranslationKey } from '@/i18n/locales/th';
import type { MobileAccessView } from './users.api';

const RECENT_MS = 7 * 86_400_000;

export type MobileAccessBadge = {
  tone: Extract<StatusTone, 'success' | 'neutral' | 'warning' | 'info' | 'destructive'>;
  key: TranslationKey;
  at?: string;
  count?: number;
};

function isRecent(at: string | null, now: Date): at is string {
  return at !== null && now.getTime() - new Date(at).getTime() <= RECENT_MS;
}

export function mobileAccessBadges(view: MobileAccessView | null, now: Date): MobileAccessBadge[] {
  if (!view) return [];
  const badges: MobileAccessBadge[] = [];
  if (view.state === 'active') badges.push({ tone: 'success', key: 'users.mobile.active', count: view.boundDeviceCount });
  if (view.state === 'unbound') badges.push({ tone: 'neutral', key: 'users.mobile.unbound' });
  if (view.state === 'pending') badges.push({ tone: 'warning', key: 'users.mobile.pending' });
  if (view.pendingActivationRequestId) badges.push({ tone: 'info', key: 'users.mobile.activationRequested' });
  if (isRecent(view.lastBoundAt, now)) badges.push({ tone: 'info', key: 'users.mobile.recentlyBound', at: view.lastBoundAt });
  if (isRecent(view.lastSelfResetAt, now)) {
    badges.push({ tone: 'info', key: 'users.mobile.recentlySelfReset', at: view.lastSelfResetAt });
  }
  if (view.selfServiceLocked) badges.push({ tone: 'destructive', key: 'users.mobile.selfServiceLocked' });
  return badges;
}
