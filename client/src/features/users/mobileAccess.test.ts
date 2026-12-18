import { describe, expect, it } from 'vitest';

import { mobileAccessBadges } from './mobileAccess';
import type { MobileAccessView } from './users.api';

const view = (over: Partial<MobileAccessView>): MobileAccessView => ({
  state: 'active',
  boundDeviceCount: 1,
  lastBoundAt: null,
  lastSelfResetAt: null,
  selfServiceLocked: false,
  pendingActivationRequestId: null,
  ...over,
});

describe('mobileAccessBadges', () => {
  const active = (count: number) => ({ tone: 'success', key: 'users.mobile.active', count });

  it('shows nothing for other roles', () => {
    expect(mobileAccessBadges(null)).toEqual([]);
  });

  it('marks an active account with its linked phone count', () => {
    expect(mobileAccessBadges(view({}))).toEqual([active(1)]);
    expect(mobileAccessBadges(view({ boundDeviceCount: 2 }))).toEqual([active(2)]);
  });

  it('shows just the pending status for an account with an open request', () => {
    expect(mobileAccessBadges(view({ state: 'pending', boundDeviceCount: 0, pendingActivationRequestId: '9' }))).toEqual([
      { tone: 'warning', key: 'users.mobile.pending' },
    ]);
  });

  it('marks an unbound account without the pending badge', () => {
    expect(mobileAccessBadges(view({ state: 'unbound', boundDeviceCount: 0 }))).toEqual([
      { tone: 'neutral', key: 'users.mobile.unbound' },
    ]);
  });

  it('shows the last binding regardless of its age, alongside the count only', () => {
    const old = '2026-11-01T12:00:00Z';
    expect(mobileAccessBadges(view({ lastBoundAt: old, lastSelfResetAt: '2026-12-15T12:00:00Z', selfServiceLocked: true }))).toEqual([
      active(1),
      { tone: 'info', key: 'users.mobile.lastBound', at: old },
    ]);
  });
});
