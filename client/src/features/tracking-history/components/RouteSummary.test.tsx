import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '@/test/renderPage';
import type { RouteHistory } from '../history.contract';
import { RouteSummary } from './RouteSummary';

const route = (over: Partial<RouteHistory>): RouteHistory => ({
  device: { id: '7', code: 'CAM-7', name: null },
  from: '2026-11-22T17:00:00.000Z',
  to: '2026-11-23T17:00:00.000Z',
  rules: { stopRadiusM: 30, stopMinMinutes: 3, gapSeconds: 150 },
  pointCount: 2,
  suspectCount: 0,
  staleStartCount: 0,
  spikeCount: 0,
  smoothedCount: 0,
  truncated: false,
  start: { lat: 13.75, lng: 100.5, at: '2026-11-23T01:00:00.000Z' },
  end: { lat: 13.8, lng: 100.6, at: '2026-11-23T02:00:00.000Z' },
  totalDistanceM: 1200,
  totalDistanceApprox: false,
  segments: [],
  gaps: [],
  timeline: [],
  ...over,
}) as RouteHistory;

describe('RouteSummary', () => {
  it('adds the year to the endpoint times only when the window spans two years', () => {
    const { unmount } = renderWithProviders(<RouteSummary route={route({})} stops={0} onFocus={vi.fn()} />);
    expect(screen.getByRole('region', { name: 'สรุปเส้นทาง' })).not.toHaveTextContent('2569');
    unmount();

    renderWithProviders(<RouteSummary route={route({
      from: '2026-12-31T13:00:00.000Z',
      to: '2027-01-01T13:00:00.000Z',
      start: { lat: 13.75, lng: 100.5, at: '2026-12-31T16:30:05.000Z' },
      end: { lat: 13.8, lng: 100.6, at: '2026-12-31T17:20:00.000Z' },
    })} stops={0} onFocus={vi.fn()} />);
    const summary = screen.getByRole('region', { name: 'สรุปเส้นทาง' });
    expect(summary).toHaveTextContent(/31\sธ\.ค\.\s2569\s23:30:05/);
    expect(summary).toHaveTextContent(/1\sม\.ค\.\s2570\s00:20:00/);
  });

  it('lists start and end and focuses the map on the one pressed', async () => {
    const onFocus = vi.fn();
    renderWithProviders(<RouteSummary route={route({})} stops={2} onFocus={onFocus} />);

    const summary = screen.getByRole('region', { name: 'สรุปเส้นทาง' });
    expect(within(summary).getAllByRole('listitem').map((item) => item.dataset.kind)).toEqual(['start', 'end']);
    expect(summary).toHaveTextContent('2 แห่ง');

    await userEvent.click(within(summary).getByRole('button', { name: /^จุดสิ้นสุด/ }));
    expect(onFocus).toHaveBeenCalledExactlyOnceWith([13.8, 100.6], 'end');
  });

  it('lists only the endpoint the route has', () => {
    renderWithProviders(<RouteSummary route={route({ end: null })} stops={0} onFocus={vi.fn()} />);

    const items = within(screen.getByRole('region', { name: 'สรุปเส้นทาง' })).getAllByRole('listitem');
    expect(items.map((item) => item.dataset.kind)).toEqual(['start']);
  });

  it('shows only the totals when the route has no endpoints', () => {
    renderWithProviders(
      <RouteSummary route={route({ start: null, end: null, totalDistanceApprox: true })} stops={0} onFocus={vi.fn()} />,
    );

    const summary = screen.getByRole('region', { name: 'สรุปเส้นทาง' });
    expect(within(summary).queryByRole('list')).not.toBeInTheDocument();
    expect(within(summary).queryByRole('button')).not.toBeInTheDocument();
    expect(summary).toHaveTextContent('ระยะทางรวม');
    expect(summary).toHaveTextContent('≈');
    expect(summary).toHaveTextContent('0 แห่ง');
  });
});
