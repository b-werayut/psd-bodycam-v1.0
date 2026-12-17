import { describe, expect, it } from 'vitest';

import { mobileAccessBadges } from './mobileAccess';
import type { MobileAccessView } from './users.api';

const NOW = new Date('2026-12-15T12:00:00Z');
const DAY_MS = 86_400_000;

const view = (over: Partial<MobileAccessView>): MobileAccessView => ({
  state: 'active',
  boundDeviceCount: 1,
  lastBoundAt: null,
  lastSelfResetAt: null,
  selfServiceLocked: false,
  pendingActivationRequestId: null,
  ...over,
});

const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

describe('mobileAccessBadges', () => {
  const active = (count: number) => ({ tone: 'success', key: 'users.mobile.active', count });

  it('shows nothing for other roles', () => {
    expect(mobileAccessBadges(null, NOW)).toEqual([]);
  });

  it('marks an active account with its linked phone count', () => {
    expect(mobileAccessBadges(view({ lastBoundAt: ago(8 * DAY_MS) }), NOW)).toEqual([active(1)]);
    expect(mobileAccessBadges(view({ boundDeviceCount: 2 }), NOW)).toEqual([active(2)]);
  });

  it('marks a pending account and its open request', () => {
    expect(mobileAccessBadges(view({ state: 'pending', boundDeviceCount: 0, pendingActivationRequestId: '9' }), NOW)).toEqual([
      { tone: 'warning', key: 'users.mobile.pending' },
      { tone: 'info', key: 'users.mobile.activationRequested' },
    ]);
  });

  it('marks an unbound account without the pending badge', () => {
    expect(mobileAccessBadges(view({ state: 'unbound', boundDeviceCount: 0 }), NOW)).toEqual([
      { tone: 'neutral', key: 'users.mobile.unbound' },
    ]);
  });

  it('shows recent binding and self reset within 7 days only', () => {
    const recent = ago(7 * DAY_MS - 1000);
    expect(mobileAccessBadges(view({ lastBoundAt: recent, lastSelfResetAt: recent }), NOW)).toEqual([
      active(1),
      { tone: 'info', key: 'users.mobile.recentlyBound', at: recent },
      { tone: 'info', key: 'users.mobile.recentlySelfReset', at: recent },
    ]);
    const old = ago(7 * DAY_MS + 1000);
    expect(mobileAccessBadges(view({ lastBoundAt: old, lastSelfResetAt: old }), NOW)).toEqual([active(1)]);
  });

  it('flags a locked self-service channel', () => {
    expect(mobileAccessBadges(view({ selfServiceLocked: true }), NOW)).toEqual([
      active(1),
      { tone: 'destructive', key: 'users.mobile.selfServiceLocked' },
    ]);
  });
});
