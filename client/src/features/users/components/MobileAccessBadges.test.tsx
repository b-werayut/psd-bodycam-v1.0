import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { translate } from '@/i18n/translate';
import { formatDateTime } from '@/lib/time';
import { renderWithProviders } from '../testUtils';
import { MobileAccessBadges } from './MobileAccessBadges';

describe('MobileAccessBadges', () => {
  it('shows only the linked device count and the last binding time', () => {
    const boundAt = '2026-11-01T12:00:00Z';
    renderWithProviders(
      <MobileAccessBadges
        view={{
          state: 'active',
          boundDeviceCount: 1,
          lastBoundAt: boundAt,
          lastSelfResetAt: '2026-12-15T12:00:00Z',
          selfServiceLocked: true,
          pendingActivationRequestId: null,
        }}
      />,
    );
    expect(
      screen.getByText(translate('th', 'users.mobile.lastBound', { time: formatDateTime(boundAt, 'th') })),
    ).toBeInTheDocument();
    expect(screen.getByText(translate('th', 'users.mobile.active', { count: 1 }))).toBeInTheDocument();
    expect(document.querySelectorAll('[data-tone]')).toHaveLength(2);
  });
});
