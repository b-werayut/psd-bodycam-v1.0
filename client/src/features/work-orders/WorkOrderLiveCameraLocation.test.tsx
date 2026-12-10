import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LiveDevice } from '@/features/tracking/liveMerge';
import { translate } from '@/i18n/translate';
import { renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { WorkOrderLiveCameraLocation } from './WorkOrderLiveCameraLocation';

const positions = vi.hoisted(() => ({
  devices: [] as LiveDevice[],
  isPending: false,
  isError: false,
  refetch: vi.fn(),
}));
vi.mock('@/features/tracking/useLivePositions', () => ({
  useLivePositions: () => ({ ...positions, fixActiveSeconds: 60 }),
}));
vi.mock('./CameraPositionMap', () => ({
  default: ({ label, stale }: { label: string; stale: boolean }) => (
    <div data-testid="camera-map" data-stale={String(stale)}>{label}</div>
  ),
}));

const NOW = new Date('2026-11-25T03:00:00.000Z');
const camera = (over: Partial<LiveDevice> = {}): LiveDevice => ({
  id: '1', deviceCode: 'SIM-0001', name: '  ', lat: 13.5, lng: 100.25, speedKph: null,
  lastFixAt: new Date(NOW.getTime() - 50_000).toISOString(), platformState: 'online',
  platformStatusFetchedAt: null, live: true, ...over,
});

describe('WorkOrderLiveCameraLocation', () => {
  beforeEach(() => {
    signIn(['tracking:view']);
    positions.devices = [];
    positions.isPending = false;
    positions.isError = false;
    positions.refetch.mockReset();
  });
  afterEach(() => {
    signOut();
    vi.useRealTimers();
  });

  it('explains a missing camera id to a user who may track', () => {
    renderWithProviders(<WorkOrderLiveCameraLocation deviceId={null} />);
    expect(screen.getByText(translate('th', 'workOrders.liveMap.noFix'))).toBeInTheDocument();
  });

  it('offers a retry when positions failed to load', () => {
    positions.isError = true;
    renderWithProviders(<WorkOrderLiveCameraLocation deviceId="1" />);
    expect(screen.getByRole('status')).toHaveTextContent(translate('th', 'workOrders.liveMap.failed'));
    fireEvent.click(screen.getByRole('button', { name: translate('th', 'common.retry') }));
    expect(positions.refetch).toHaveBeenCalledTimes(1);
  });

  it('turns a recent fix into the last known position as time passes', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(NOW);
    positions.devices = [camera()];
    renderWithProviders(<WorkOrderLiveCameraLocation deviceId="1" />);
    const map = await screen.findByTestId('camera-map');
    expect(map).toHaveAttribute('data-stale', 'false');
    expect(map).toHaveTextContent(translate('th', 'workOrders.liveMap.marker', { camera: 'SIM-0001' }));
    expect(screen.getByText(translate('th', 'workOrders.liveMap.recent'))).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(15_000); });
    expect(screen.getByTestId('camera-map')).toHaveAttribute('data-stale', 'true');
    expect(screen.getByText(translate('th', 'workOrders.liveMap.lastKnown'))).toBeInTheDocument();
  });

  it('reports a failed copy of the coordinates', async () => {
    positions.devices = [camera({ lastFixAt: '2026-11-25T00:00:00.000Z' })];
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderWithProviders(<WorkOrderLiveCameraLocation deviceId="1" />);
    await screen.findByTestId('camera-map');
    fireEvent.click(screen.getByRole('button', { name: translate('th', 'tracking.card.copyCoordinates') }));
    expect(await screen.findByText(translate('th', 'tracking.card.copyFailed'))).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith('13.500000, 100.250000');
  });

  it('tags the map and the coordinates card so the live dialog can place them apart', async () => {
    positions.devices = [camera()];
    renderWithProviders(<WorkOrderLiveCameraLocation deviceId="1" />);
    const map = await screen.findByTestId('camera-map');
    expect(map.closest('[data-slot="location-map"]')).not.toBeNull();
    expect(screen.getByText('13.500000, 100.250000').closest('[data-slot="location-fix"]')).not.toBeNull();
  });

  it('places the no-fix message where the map goes', () => {
    renderWithProviders(<WorkOrderLiveCameraLocation deviceId="1" />);
    expect(screen.getByRole('status').closest('[data-slot="location-map"]')).not.toBeNull();
  });
});
