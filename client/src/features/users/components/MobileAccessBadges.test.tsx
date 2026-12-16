import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { translate } from '@/i18n/translate';
import { formatDateTime } from '@/lib/time';
import { renderWithProviders } from '../testUtils';
import { MobileAccessBadges } from './MobileAccessBadges';

describe('MobileAccessBadges', () => {
  it('shows the time on a recently bound badge', () => {
    const boundAt = new Date(Date.now() - 60_000).toISOString();
    renderWithProviders(
      <MobileAccessBadges
        view={{
          state: 'active',
          boundDeviceCount: 1,
          lastBoundAt: boundAt,
          lastSelfResetAt: null,
          selfServiceLocked: false,
          pendingActivationRequestId: null,
        }}
      />,
    );
    expect(
      screen.getByText(translate('th', 'users.mobile.recentlyBound', { time: formatDateTime(boundAt, 'th') })),
    ).toBeInTheDocument();
  });
});
