import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { translate } from '@/i18n/translate';
import { apiError, renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { WorkOrderDetailContent, WorkOrderDetailStatus } from './WorkOrderDetailContent';
import { workOrdersApi, type BookingFull, type BookingSummary, type WorkOrderDetail } from './workOrders.api';

vi.mock('./workOrders.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./workOrders.api')>();
  return { ...actual, workOrdersApi: { list: vi.fn(), detail: vi.fn(), cameras: vi.fn(), events: vi.fn() } };
});
vi.mock('./WorkOrderSiteMap', () => ({
  WorkOrderSiteMap: ({ point, name }: { point: [number, number]; name: string }) => (
    <div data-testid="site-map" data-name={name}>{point.join(', ')}</div>
  ),
}));

const NONE = translate('th', 'workOrders.detail.empty');
const getEvents = vi.mocked(workOrdersApi.events);

const full = (over: Partial<BookingFull> = {}): BookingFull => ({
  id: '21', sourceSystem: 'smart-booking', externalJobId: 'EXT-9', externalJobNo: null, doNo: null, shNo: null,
  status: 2, rawStatus: null, plannedStartAt: null, plannedEndAt: null, scheduledDate: null,
  checkInAt: null, checkOutAt: null, deviceRefs: [],
  site: { name: null, address: null, lat: 13.5, lng: 100.25 }, lastSyncedAt: '2026-11-25T03:00:00.000Z', detail: true,
  ...over,
});
const summary: BookingSummary = {
  id: '21', externalJobNo: null, doNo: null, shNo: null, plannedStartAt: null, plannedEndAt: null, siteName: null, detail: false,
};
const detail = (over: Partial<WorkOrderDetail> = {}): WorkOrderDetail => ({
  id: '11', workOrderNo: 'WO-0011', title: 'งาน', status: 1, needsReview: false, team: null, leader: null,
  booking: full(), workWindow: null, openedAt: null, closedAt: null, lastActivityAt: null, cameras: [], rowVersion: 1,
  closeReason: null, reviewReasons: [], note: null, availableActions: [],
  ...over,
});

describe('WorkOrderDetailContent', () => {
  beforeEach(() => {
    signIn(['work-orders:read']);
    getEvents.mockResolvedValue([]);
  });
  afterEach(() => {
    signOut();
    vi.clearAllMocks();
  });

  it('shows placeholders for every missing job value and names the map pin after the site field', async () => {
    renderWithProviders(<WorkOrderDetailContent workOrder={detail()} inDialog />);
    expect(await screen.findByText(translate('th', 'workOrders.detail.noEvents'))).toBeInTheDocument();
    expect(screen.getByText(translate('th', 'workOrders.noTeam'))).toBeInTheDocument();
    expect(screen.getAllByText(NONE).length).toBeGreaterThanOrEqual(8);
    const map = await screen.findByTestId('site-map');
    expect(map).toHaveAttribute('data-name', translate('th', 'workOrders.detail.field.site'));
    expect(map.parentElement).toHaveClass('lg:flex-1');
    expect(screen.getByText('13.500000, 100.250000')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: translate('th', 'workOrders.detail.job'), level: 3 })).toBeInTheDocument();
  });

  it('shows a summary site name and a team without a name', async () => {
    renderWithProviders(
      <WorkOrderDetailContent workOrder={detail({ booking: summary, team: { id: '3', code: 'T3', name: null } })} />,
    );
    await screen.findByText(translate('th', 'workOrders.detail.noEvents'));
    expect(screen.getByText(translate('th', 'workOrders.noTeam'))).toBeInTheDocument();
    expect(screen.queryByTestId('site-map')).not.toBeInTheDocument();
  });

  it('renders a note under a heading that matches the page or dialog level', async () => {
    const { unmount } = renderWithProviders(<WorkOrderDetailContent workOrder={detail({ note: 'ระวังสุนัข' })} />);
    expect(screen.getByRole('heading', { name: translate('th', 'workOrders.detail.note'), level: 2 })).toBeInTheDocument();
    expect(screen.getByText('ระวังสุนัข')).toBeInTheDocument();
    await screen.findByText(translate('th', 'workOrders.detail.noEvents'));
    unmount();
    renderWithProviders(<WorkOrderDetailContent workOrder={detail({ note: 'ระวังสุนัข' })} inDialog />);
    expect(screen.getByRole('heading', { name: translate('th', 'workOrders.detail.note'), level: 3 })).toBeInTheDocument();
    await screen.findByText(translate('th', 'workOrders.detail.noEvents'));
  });

  it('describes unknown event types and status changes from no status', async () => {
    getEvents.mockResolvedValue([
      { id: '1', eventType: 2, fromStatus: null, toStatus: 1, source: 2, actorUserId: null, trackingSessionId: null, reason: null, detail: null, occurredAt: '2026-11-25T01:00:00.000Z' },
      { id: '2', eventType: 9, fromStatus: null, toStatus: null, source: 2, actorUserId: null, trackingSessionId: null, reason: null, detail: null, occurredAt: '2026-11-25T02:00:00.000Z' },
    ]);
    renderWithProviders(<WorkOrderDetailContent workOrder={detail()} />);
    expect(await screen.findByText(translate('th', 'workOrders.event.other'))).toBeInTheDocument();
    expect(screen.getByText(translate('th', 'workOrders.event.statusChanged', {
      from: NONE, to: translate('th', 'workOrders.status.open'),
    }))).toBeInTheDocument();
  });

  it('retries a failed timeline', async () => {
    getEvents.mockRejectedValueOnce(apiError(500, {})).mockResolvedValueOnce([]);
    renderWithProviders(<WorkOrderDetailContent workOrder={detail()} />);
    await userEvent.click(await screen.findByRole('button', { name: translate('th', 'common.retry') }));
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(translate('th', 'workOrders.detail.noEvents'))).toBeInTheDocument();
  });

  it('shows the site name above the coordinates on the page map', async () => {
    renderWithProviders(
      <WorkOrderDetailContent workOrder={detail({ booking: full({ site: { name: 'คลัง', address: null, lat: 13.5, lng: 100.25 } }) })} />,
    );
    const map = await screen.findByTestId('site-map');
    expect(map).toHaveAttribute('data-name', 'คลัง');
    expect(map.parentElement).toHaveClass('lg:h-[36rem]');
    expect(screen.getAllByText('คลัง').length).toBe(2);
  });
});

describe('WorkOrderDetailStatus', () => {
  it('skips review reasons it has no wording for', () => {
    renderWithProviders(<WorkOrderDetailStatus workOrder={detail({ reviewReasons: [1, 99] })} />);
    expect(screen.getByText(translate('th', 'workOrders.detail.reviewReason.1'))).toBeInTheDocument();
    expect(screen.queryByText('workOrders.detail.reviewReason.99')).not.toBeInTheDocument();
  });
});
