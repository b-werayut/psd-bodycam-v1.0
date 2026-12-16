import { describe, expect, it } from 'vitest';

import { passwordSetupBadge } from './passwordSetup';

describe('passwordSetupBadge', () => {
  const expiresAt = '2026-12-19T03:00:00.000Z';

  it('pending shows a warning with its expiry', () => {
    expect(passwordSetupBadge({ state: 'pending', expiresAt, requestedAt: null })).toEqual({ tone: 'warning', key: 'users.setup.pending', at: expiresAt });
  });

  it('expired shows a destructive badge', () => {
    expect(passwordSetupBadge({ state: 'expired', expiresAt, requestedAt: null })).toEqual({ tone: 'destructive', key: 'users.setup.expired', at: expiresAt });
  });

  it.each(['set', 'none'] as const)('%s shows nothing', (state) => {
    expect(passwordSetupBadge({ state, expiresAt: null, requestedAt: null })).toBeNull();
  });

  it('a missing view shows nothing', () => {
    expect(passwordSetupBadge(null)).toBeNull();
  });
});
