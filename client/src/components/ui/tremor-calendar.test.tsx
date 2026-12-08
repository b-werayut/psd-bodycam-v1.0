import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '@/test/renderPage';
import { TremorCalendar } from './tremor-calendar';

const TODAY = new Date(2026, 11, 8);
const todayMarker = () => {
  const button = document.querySelector<HTMLElement>(`[data-day="${TODAY.toLocaleDateString()}"]`);
  const marker = button?.querySelector('span[aria-hidden="true"]');
  if (!marker) throw new Error('Today is not marked');
  return marker;
};

describe('TremorCalendar', () => {
  it('marks today in the primary colour', () => {
    renderWithProviders(<TremorCalendar mode="single" today={TODAY} defaultMonth={TODAY} />);
    expect(screen.getByText('ธันวาคม 2569')).toBeInTheDocument();
    expect(todayMarker()).toHaveClass('bg-primary');
    expect(todayMarker()).not.toHaveClass('bg-primary-foreground');
    expect(todayMarker()).not.toHaveClass('bg-muted-foreground/50');
  });

  it('inverts the marker on a selected today and dims it on a disabled today', () => {
    const { unmount } = renderWithProviders(<TremorCalendar mode="single" today={TODAY} defaultMonth={TODAY} selected={TODAY} />);
    expect(todayMarker()).toHaveClass('bg-primary-foreground');
    unmount();
    renderWithProviders(<TremorCalendar mode="single" today={TODAY} defaultMonth={TODAY} disabled={{ after: new Date(2026, 11, 7) }} />);
    expect(todayMarker()).toHaveClass('bg-muted-foreground/50');
  });
});
