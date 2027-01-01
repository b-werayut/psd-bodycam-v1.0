import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { historyApi } from '@/features/tracking-history/history.api';
import { trackingApi } from '@/features/tracking/tracking.api';
import { apiError, renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { watchTableScroll } from '@/test/tableScroll';
import { WorkOrdersPage } from './WorkOrdersPage';
import { workOrdersApi, type WorkOrderRow } from './workOrders.api';

const live = vi.hoisted(() => ({ listeners: new Map<string, Set<() => void>>() }));
vi.mock('@/providers/RealtimeProvider', () => ({
  useRealtime: () => ({
    connected: true,
    subscribe: (event: string, listener: () => void) => {
      const listeners = live.listeners.get(event) ?? new Set();
      listeners.add(listener);
      live.listeners.set(event, listeners);
      return () => listeners.delete(listener);
    },
  }),
}));
const player = vi.hoisted(() => ({ unmounts: 0 }));
vi.mock('@/features/streaming/components/StreamPlayer', () => ({
  StreamPlayer: ({ device }: { device: { deviceCode: string } }) => {
    useEffect(() => () => { player.unmounts += 1; }, []);
    return <div data-testid="player">{device.deviceCode}</div>;
  },
}));
vi.mock('./workOrders.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./workOrders.api')>();
  return { ...actual, workOrdersApi: { list: vi.fn(), detail: vi.fn(), cameras: vi.fn(), events: vi.fn() } };
});
vi.mock('@/features/tracking/tracking.api', () => ({ trackingApi: { positions: vi.fn() } }));
vi.mock('./CameraPositionMap', () => ({ default: () => <div data-testid="camera-map" /> }));

const row = (over: Partial<WorkOrderRow> = {}): WorkOrderRow => ({
  id: '11',
  workOrderNo: 'WO-0011',
  title: 'ส่งของลาดพร้าว',
  status: 1,
  needsReview: false,
  team: { id: '3', code: 'T3', name: 'ทีม 3' },
  leader: { id: '4', name: 'สมชาย ใจดี' },
  booking: {
    id: '21',
    externalJobNo: 'BK-77',
    doNo: 'DO-1',
    shNo: 'SH-1',
    plannedStartAt: '2026-11-25T01:00:00.000Z',
    plannedEndAt: null,
    siteName: 'ลาดพร้าว',
    detail: false,
  },
  workWindow: { from: '2026-11-25T02:00:00.000Z', to: null },
  openedAt: '2026-11-25T02:00:00.000Z',
  closedAt: null,
  lastActivityAt: null,
  cameras: [
    {
      deviceRef: 'CAM-A',
      deviceId: '1',
      deviceCode: 'SIM-0001',
      name: null,
      platformState: 'online',
      platformStatusFetchedAt: '2026-11-25T02:30:00.000Z',
      fromSession: false,
    },
    {
      deviceRef: 'CAM-X',
      deviceId: null,
      deviceCode: null,
      name: null,
      platformState: 'unknown',
      platformStatusFetchedAt: null,
      fromSession: false,
    },
  ],
  rowVersion: 1,
  ...over,
});

const list = vi.mocked(workOrdersApi.list);
const lastFixAt = vi.spyOn(historyApi, 'lastFixAt');
const Where = () => {
  const l = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <div data-testid="where">{l.pathname + l.search}</div>
      <button type="button" onClick={() => navigate('/work-orders?status=1')}>
        go-open
      </button>
      <button type="button" onClick={() => navigate('/work-orders')}>
        go-menu
      </button>
      <button type="button" onClick={() => navigate(-1)}>
        go-back
      </button>
    </>
  );
};
const renderPage = (url: string | string[] = '/work-orders') =>
  renderWithProviders(
    <MemoryRouter
      initialEntries={Array.isArray(url) ? url : [url]}
      initialIndex={Array.isArray(url) ? url.length - 1 : 0}
    >
      <Routes>
        <Route
          path="/work-orders"
          element={
            <>
              <WorkOrdersPage />
              <Where />
            </>
          }
        />
        <Route path="/work-orders/:id" element={<Where />} />
        <Route path="/tracking/history" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  player.unmounts = 0;
  list.mockReset();
  list.mockResolvedValue({ data: [row()], page: 1, pageSize: 20, total: 1 });
  lastFixAt.mockReset().mockResolvedValue(null);
  vi.mocked(workOrdersApi.detail).mockReset();
  vi.mocked(workOrdersApi.detail).mockResolvedValue({
    ...row(), closeReason: null, reviewReasons: [], note: null, availableActions: [],
  });
  vi.mocked(workOrdersApi.cameras).mockReset().mockResolvedValue(row().cameras);
  vi.mocked(workOrdersApi.events).mockReset();
  vi.mocked(workOrdersApi.events).mockResolvedValue([]);
  live.listeners.clear();
  signIn(['work-orders:read']);
});
afterEach(() => signOut());

describe('WorkOrdersPage', () => {
  it('renders rows with WO no, DO/SH, window text, team, cameras with state', async () => {
    renderPage();
    const table = await screen.findByRole('table');
    expect(within(table).getByText('WO-0011')).toBeInTheDocument();
    expect(within(table).getByText(/DO-1/)).toBeInTheDocument();
    expect(within(table).getByText(/SH-1/)).toBeInTheDocument();
    expect(within(table).getByText(/ปฏิบัติงานจริง/)).toBeInTheDocument();
    expect(within(table).getByText(/ตอนนี้/)).toBeInTheDocument();
    expect(within(table).getByText('ทีม 3')).toBeInTheDocument();
    expect(within(table).getByText('SIM-0001')).toBeInTheDocument();
    expect(within(table).getByText('กำลังดำเนินการ')).toBeInTheDocument();
    expect(screen.queryByText(/อัปเดตสถานะกล้อง/)).not.toBeInTheDocument();
    expect(list).toHaveBeenCalledWith({ page: 1, pageSize: 20 });
  });

  it('a cancelled order that never checked in shows the plan, not รอเริ่ม', async () => {
    list.mockResolvedValue({
      data: [row({ status: 3, workWindow: null, openedAt: null })],
      page: 1,
      pageSize: 20,
      total: 1,
    });
    renderPage();
    const table = await screen.findByRole('table');
    expect(within(table).getByText('ยกเลิก')).toBeInTheDocument();
    expect(within(table).getByText(/^แผน /)).toBeInTheDocument();
    expect(within(table).queryByText(/รอเริ่ม/)).not.toBeInTheDocument();
  });

  it('a closed order without times shows — in the time column, not รอเริ่ม', async () => {
    list.mockResolvedValue({
      data: [
        row({
          status: 2,
          workWindow: null,
          openedAt: null,
          booking: { ...row().booking, plannedStartAt: null },
        }),
      ],
      page: 1,
      pageSize: 20,
      total: 1,
    });
    renderPage();
    const table = await screen.findByRole('table');
    expect(within(table).getByText('ปิดแล้ว')).toBeInTheDocument();
    expect(within(table).getByRole('cell', { name: '—' })).toBeInTheDocument();
    expect(within(table).queryByText(/รอเริ่ม/)).not.toBeInTheDocument();
  });

  it('the Planned tab sets ?status=6 and refetches', async () => {
    renderPage();
    await screen.findByRole('table');
    await userEvent.click(screen.getByRole('tab', { name: 'รอเริ่ม' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('?status=6'));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ status: 6, page: 1, pageSize: 20 }));
  });

  it('typing a search sets ?q= after a pause', async () => {
    renderPage();
    await screen.findByRole('table');
    await userEvent.type(screen.getByRole('searchbox'), 'WO-9');
    expect(screen.getByTestId('where')).not.toHaveTextContent('q=');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('q=WO-9'));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ q: 'WO-9', page: 1, pageSize: 20 }));
  });

  it('filters camera status, preserves other filters and resets pagination', async () => {
    list.mockResolvedValue({ data: [row()], page: 1, pageSize: 20, total: 45 });
    renderPage('/work-orders?status=1&q=WO');
    await screen.findByRole('table');
    await userEvent.click(screen.getByRole('button', { name: 'ไปหน้าถัดไปของรายการใบงาน' }));
    const select = screen.getByRole('combobox', { name: 'สถานะกล้อง' });
    await userEvent.selectOptions(select, 'online');
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ status: 1, q: 'WO', cameraStatus: 'online', page: 1, pageSize: 20 }));
    expect(screen.getByTestId('where')).toHaveTextContent('cameraStatus=online');
    await userEvent.selectOptions(select, 'offline');
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ status: 1, q: 'WO', cameraStatus: 'offline', page: 1, pageSize: 20 }));
    await userEvent.selectOptions(select, '');
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ status: 1, q: 'WO', page: 1, pageSize: 20 }));
    expect(screen.getByTestId('where')).not.toHaveTextContent('cameraStatus=');
  });

  it('shows the first row again after the page or a filter changes', async () => {
    list.mockResolvedValue({ data: [row()], page: 1, pageSize: 20, total: 45 });
    renderPage('/work-orders');
    const toFirstRow = watchTableScroll(await screen.findByRole('table'));

    await userEvent.click(screen.getByRole('button', { name: 'ไปหน้าถัดไปของรายการใบงาน' }));
    expect(toFirstRow).toHaveBeenCalledExactlyOnceWith({ top: 0 });

    toFirstRow.mockClear();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'สถานะกล้อง' }), 'online');
    expect(toFirstRow).toHaveBeenCalledWith({ top: 0 });
  });

  it('restores camera status from the URL and shows filtered empty results', async () => {
    list.mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
    renderPage('/work-orders?cameraStatus=offline');
    expect(await screen.findByText('ไม่พบใบงานที่ตรงกับเงื่อนไข')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'สถานะกล้อง' })).toHaveValue('offline');
    expect(list).toHaveBeenLastCalledWith({ cameraStatus: 'offline', page: 1, pageSize: 20 });
  });

  it('ignores an unsupported camera status in the URL', async () => {
    renderPage('/work-orders?cameraStatus=invalid');
    await screen.findByRole('table');
    expect(screen.getByRole('combobox', { name: 'สถานะกล้อง' })).toHaveValue('');
    expect(list).toHaveBeenLastCalledWith({ page: 1, pageSize: 20 });
  });

  it('a menu click to /work-orders after a search empties the box and the URL stays without q', async () => {
    renderPage();
    await screen.findByRole('table');
    await userEvent.type(screen.getByRole('searchbox'), 'abc');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('q=abc'));

    await userEvent.click(screen.getByRole('button', { name: 'go-menu' }));
    expect(screen.getByRole('searchbox')).toHaveValue('');
    await act(() => new Promise((resolve) => setTimeout(resolve, 450)));
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/work-orders$/);
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(list).toHaveBeenLastCalledWith({ page: 1, pageSize: 20 });
  });

  it('browser Back to another q puts that q in the box and keeps it in the URL', async () => {
    renderPage(['/work-orders?q=old', '/work-orders?q=new']);
    await screen.findByRole('table');
    expect(screen.getByRole('searchbox')).toHaveValue('new');

    await userEvent.click(screen.getByRole('button', { name: 'go-back' }));
    expect(screen.getByRole('searchbox')).toHaveValue('old');
    await act(() => new Promise((resolve) => setTimeout(resolve, 450)));
    expect(screen.getByTestId('where')).toHaveTextContent('/work-orders?q=old');
    expect(screen.getByRole('searchbox')).toHaveValue('old');
  });

  it('opens details from the work-order number without leaving the list', async () => {
    renderPage();
    await userEvent.click(await screen.findByText('WO-0011'));
    expect(await screen.findByRole('dialog', { name: 'ส่งของลาดพร้าว' })).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/work-orders$/);
  });

  it('an unknown camera shows ไม่พบในระบบ', async () => {
    renderPage();
    expect(await screen.findByText(/ไม่พบในระบบ/)).toBeInTheDocument();
    expect(screen.getByText(/CAM-X/)).toBeInTheDocument();
  });

  it('hides live tools without streaming:view-live permission', async () => {
    renderPage();
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: /ดูสด/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ดูข้อมูลใบงาน WO-0011' })).toBeEnabled();
  });

  it('opens route history of the work order camera over the work time', async () => {
    signIn(['work-orders:read', 'tracking:history']);
    list.mockResolvedValue({
      data: [row({ workWindow: { from: '2026-11-25T02:00:00.000Z', to: '2026-11-25T04:00:00.000Z' } })],
      page: 1, pageSize: 20, total: 1,
    });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'ดูประวัติเส้นทาง WO-0011' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(
      '/tracking/history?deviceId=1&from=2026-11-25T02%3A00%3A00.000Z&to=2026-11-25T04%3A00%3A00.000Z',
    ));
    expect(lastFixAt).not.toHaveBeenCalled();
  });

  it('opens the latest stretch with points when a long work order has none in its last 35 days', async () => {
    signIn(['work-orders:read', 'tracking:history']);
    lastFixAt.mockResolvedValue('2026-10-01T05:00:00.000Z');
    list.mockResolvedValue({
      data: [row({ workWindow: { from: '2026-08-01T00:00:00.000Z', to: null } })],
      page: 1, pageSize: 20, total: 1,
    });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'ดูประวัติเส้นทาง WO-0011' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(
      '/tracking/history?deviceId=1&from=2026-08-27T05%3A00%3A00.000Z&to=2026-10-01T05%3A00%3A00.000Z',
    ));
    expect(lastFixAt).toHaveBeenCalledExactlyOnceWith('1', '2026-08-01T00:00:00.000Z', expect.any(String));
  });

  it('ignores a second route history press while the first one is still looking up its camera', async () => {
    signIn(['work-orders:read', 'tracking:history']);
    let finish: (value: string | null) => void = () => undefined;
    lastFixAt.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    list.mockResolvedValue({
      data: [
        row({ workWindow: { from: '2026-08-01T00:00:00.000Z', to: null } }),
        row({ id: '12', workOrderNo: 'WO-0012', workWindow: { from: '2026-08-02T00:00:00.000Z', to: null } }),
      ],
      page: 1, pageSize: 20, total: 2,
    });
    renderPage();

    const first = await screen.findByRole('button', { name: 'ดูประวัติเส้นทาง WO-0011' });
    await userEvent.click(first);
    expect(first).toBeDisabled();
    expect(first).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'ดูประวัติเส้นทาง WO-0012' }));
    expect(lastFixAt).toHaveBeenCalledExactlyOnceWith('1', '2026-08-01T00:00:00.000Z', expect.any(String));

    finish('2026-10-01T05:00:00.000Z');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(
      '/tracking/history?deviceId=1&from=2026-08-27T05%3A00%3A00.000Z&to=2026-10-01T05%3A00%3A00.000Z',
    ));
  });

  it('disables route history for a work order without work time and explains why', async () => {
    signIn(['work-orders:read', 'tracking:history']);
    list.mockResolvedValue({ data: [row({ status: 6, workWindow: null, openedAt: null })], page: 1, pageSize: 20, total: 1 });
    renderPage();
    const button = await screen.findByRole('button', { name: 'ดูประวัติเส้นทาง WO-0011' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('ดูประวัติเส้นทางไม่ได้ ใบงานนี้ยังไม่มีเวลาเริ่มงาน');
  });

  it('hides route history without tracking:history permission', async () => {
    renderPage();
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: /ดูประวัติเส้นทาง/ })).not.toBeInTheDocument();
  });

  it('shows each camera name above its status, falling back to the code', async () => {
    const [named, unnamed] = [row().cameras[0], { ...row().cameras[0], deviceRef: 'CAM-B', deviceId: '2', deviceCode: 'SIM-0002' }];
    list.mockResolvedValue({ data: [row({ cameras: [{ ...named, name: 'Bodytest' }, unnamed] })], page: 1, pageSize: 20, total: 1 });
    renderPage();
    const name = await screen.findByText('Bodytest');
    const identity = name.closest('[data-slot="camera-identity"]') as HTMLElement;
    expect(identity).toHaveClass('flex-col');
    expect(within(identity).getByText('ออนไลน์')).toBeInTheDocument();
    expect(within(identity).queryByText('SIM-0001')).not.toBeInTheDocument();
    expect(screen.getByText('SIM-0002').closest('[data-slot="camera-identity"]')).not.toBeNull();
  });

  it('shows the filtered-empty state', async () => {
    list.mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
    renderPage('/work-orders?status=3');
    expect(await screen.findByText('ไม่พบใบงานที่ตรงกับเงื่อนไข')).toBeInTheDocument();
  });

  it('keeps non-action cells in the list', async () => {
    renderPage();
    await userEvent.click(await screen.findByText('ทีม 3'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/work-orders$/);
  });

  it('opens the eye tool, preserves filters and restores focus after Escape', async () => {
    const user = userEvent.setup();
    list.mockResolvedValue({ data: [row()], page: 1, pageSize: 20, total: 40 });
    renderPage('/work-orders?status=1&q=BK');
    const view = await screen.findByRole('button', { name: 'ดูข้อมูลใบงาน WO-0011' });
    await user.click(screen.getByRole('button', { name: 'ไปหน้าถัดไปของรายการใบงาน' }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ status: 1, q: 'BK', page: 2, pageSize: 20 }));
    expect(workOrdersApi.detail).not.toHaveBeenCalled();
    await user.click(view);
    const dialog = await screen.findByRole('dialog', { name: 'ส่งของลาดพร้าว' });
    expect(await within(dialog).findByRole('region', { name: 'ข้อมูลงาน' })).toBeInTheDocument();
    expect(within(dialog).getByText('WO-0011')).toBeInTheDocument();
    expect(workOrdersApi.detail).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('where')).toHaveTextContent('/work-orders?status=1&q=BK');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(view).toHaveFocus();
    expect(screen.getByRole('searchbox')).toHaveValue('BK');
    expect(screen.getByRole('tab', { name: 'กำลังดำเนินการ' })).toHaveAttribute('data-state', 'active');
    expect(screen.getByText(/หน้า 2\/2/)).toBeInTheDocument();
  });

  it('keeps a loading dialog labelled and closable', async () => {
    vi.mocked(workOrdersApi.detail).mockImplementation(() => new Promise(() => {}));
    const user = userEvent.setup();
    renderPage();
    const view = await screen.findByRole('button', { name: 'ดูข้อมูลใบงาน WO-0011' });
    await user.click(view);
    const dialog = await screen.findByRole('dialog', { name: 'ส่งของลาดพร้าว' });
    expect(within(dialog).getByRole('heading', { name: 'ส่งของลาดพร้าว' })).toHaveFocus();
    expect(within(dialog).getByText('WO-0011')).toBeInTheDocument();
    expect(workOrdersApi.events).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'ปิด' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(view).toHaveFocus();
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('can retry a failed detail inside the dialog and close a missing work order', async () => {
    vi.mocked(workOrdersApi.detail)
      .mockRejectedValueOnce(apiError(500, { code: 'INTERNAL_ERROR', message: 'x' }))
      .mockRejectedValueOnce(apiError(404, { code: 'NOT_FOUND', message: 'x' }));
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'ดูข้อมูลใบงาน WO-0011' }));
    const dialog = await screen.findByRole('dialog', { name: 'ส่งของลาดพร้าว' });
    await user.click(await within(dialog).findByRole('button', { name: 'ลองใหม่' }));
    expect(await within(dialog).findByText('ไม่พบใบงาน')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/work-orders$/);
  });

  it('the all tab clears ?status=', async () => {
    renderPage('/work-orders?status=6');
    await screen.findByRole('table');
    await userEvent.click(screen.getByRole('tab', { name: 'ทั้งหมด' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/work-orders$/));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ page: 1, pageSize: 20 }));
  });

  it('a filter change from history (back/forward) starts at page 1', async () => {
    list.mockResolvedValue({ data: [row()], page: 1, pageSize: 20, total: 45 });
    renderPage('/work-orders?status=6');
    await screen.findByRole('table');
    await userEvent.click(screen.getByRole('button', { name: 'ไปหน้าถัดไปของรายการใบงาน' }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ status: 6, page: 2, pageSize: 20 }));
    await userEvent.click(screen.getByRole('button', { name: 'go-open' }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ status: 1, page: 1, pageSize: 20 }));
  });

  it('steps back to the last page when a refresh shrinks the total', async () => {
    list.mockImplementation(async ({ page }) => ({ data: [row()], page, pageSize: 20, total: 25 }));
    renderPage();
    await screen.findByRole('table');
    await userEvent.click(screen.getByRole('button', { name: 'ไปหน้าถัดไปของรายการใบงาน' }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ page: 2, pageSize: 20 }));

    list.mockImplementation(async ({ page }) => ({
      data: page === 1 ? [row({ workOrderNo: 'WO-FIRST' })] : [],
      page,
      pageSize: 20,
      total: 15,
    }));
    act(() => live.listeners.get('workorder:changed')?.forEach((l) => l()));
    expect(await screen.findByText('WO-FIRST', undefined, { timeout: 3000 })).toBeInTheDocument();
    expect(list).toHaveBeenLastCalledWith({ page: 1, pageSize: 20 });
  }, 10000);
});

describe('WorkOrdersPage live dialog', () => {
  beforeEach(() => signIn(['work-orders:read', 'streaming:view-live']));

  it('lets an operator copy the displayed camera position from a map without a visible heading', async () => {
    signIn(['work-orders:read', 'streaming:view-live', 'tracking:view']);
    vi.mocked(trackingApi.positions).mockResolvedValue({
      total: 1,
      fixActiveSeconds: 150,
      data: [{
        deviceId: '1', deviceCode: 'SIM-0001', name: null, lat: 13.845858, lng: 99.922912,
        speedKph: null, heading: null, lastFixAt: new Date().toISOString(), fixValid: true,
        platformState: 'online', platformStatusFetchedAt: null,
      }],
    });
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'ดูสด SIM-0001' }));

    const dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByTestId('camera-map')).toBeVisible();
    expect(dialog.queryByText('ตำแหน่งกล้อง', { exact: true })).not.toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'คัดลอกพิกัด' }));
    expect(writeText).toHaveBeenCalledExactlyOnceWith('13.845858, 99.922912');
  });

  it('names the work order and its job beside the camera in the live dialog header', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'ดูสด SIM-0001' }));

    const dialog = within(screen.getByRole('dialog'));
    const workOrder = dialog.getByText('WO-0011').closest('[data-slot="live-work-order"]') as HTMLElement;
    expect(workOrder).toBeInTheDocument();
    expect(within(workOrder).getByText('ส่งของลาดพร้าว')).toBeInTheDocument();
  });

  it('names the work order in the live dialog opened from the detail dialog', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'ดูข้อมูลใบงาน WO-0011' }));
    const detail = within(await screen.findByRole('dialog'));
    await user.click(await detail.findByRole('button', { name: 'ดูสด SIM-0001' }));

    const live = await screen.findByText('WO-0011', { selector: '[data-slot="live-work-order"] p' });
    expect(live.parentElement).toHaveTextContent('ส่งของลาดพร้าว');
  });

  it('places each camera live button beside the detail tool instead of in the camera column', async () => {
    const camera = row().cameras[0];
    list.mockResolvedValue({ data: [row({ cameras: [
      camera,
      { ...camera, deviceRef: 'CAM-B', deviceId: '2', deviceCode: 'SIM-0002', platformState: 'offline' },
    ] })], page: 1, pageSize: 20, total: 1 });
    renderPage();
    const detail = await screen.findByRole('button', { name: 'ดูข้อมูลใบงาน WO-0011' });
    const cells = within(detail.closest('tr')!).getAllByRole('cell');
    const cameras = cells[cells.length - 2];
    const tools = cells[cells.length - 1];

    expect(within(cameras).queryByRole('button')).not.toBeInTheDocument();
    expect(within(cameras).getByText('SIM-0001')).toBeInTheDocument();
    expect(within(cameras).getByText('ออฟไลน์')).toBeInTheDocument();
    expect(within(tools).getByRole('button', { name: 'ดูสด SIM-0001' })).toBeEnabled();
    expect(within(tools).getByRole('button', { name: 'ดูสด SIM-0002' })).toBeDisabled();
    expect(within(tools).getByRole('button', { name: 'ดูข้อมูลใบงาน WO-0011' })).toBeEnabled();
  });

  it.each([
    ['offline', { platformState: 'offline' as const }],
    ['unknown', { platformState: 'unknown' as const }],
    ['missing device ID', { deviceId: null }],
    ['missing device code', { deviceCode: null }],
  ])('disables the live tool for a camera that is %s', async (_label, cameraState) => {
    list.mockResolvedValue({ data: [row({ cameras: [{ ...row().cameras[0], ...cameraState }] })], page: 1, pageSize: 20, total: 1 });
    renderPage();
    const watch = await screen.findByRole('button', { name: /ดูสด/ });
    expect(watch).toBeDisabled();
    await userEvent.click(watch);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByTestId('player')).not.toBeInTheDocument();
  });

  it('updates the camera badge and live tool when camera connectivity changes', async () => {
    list.mockResolvedValue({ data: [row({ cameras: [{ ...row().cameras[0], platformState: 'offline' }] })], page: 1, pageSize: 20, total: 1 });
    renderPage();
    expect(await screen.findByRole('button', { name: 'ดูสด SIM-0001' })).toBeDisabled();

    list.mockResolvedValue({ data: [row()], page: 1, pageSize: 20, total: 1 });
    act(() => live.listeners.get('workorder:camera-status-changed')?.forEach((listener) => listener()));
    await waitFor(() => expect(screen.getByRole('button', { name: 'ดูสด SIM-0001' })).toBeEnabled(), { timeout: 3000 });
    expect(within(screen.getByRole('table')).getByText('ออนไลน์')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'ดูสด SIM-0001' }));
    expect(await screen.findByTestId('player')).toHaveTextContent('SIM-0001');
    expect(workOrdersApi.detail).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'ปิดจอ' }));
    await waitFor(() => expect(screen.queryByTestId('player')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'ดูสด SIM-0001' })).toHaveFocus();
  });

  it('stays open when a refetch drops the row it was opened from', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'ดูสด SIM-0001' }));
    expect(await screen.findByTestId('player')).toHaveTextContent('SIM-0001');

    list.mockResolvedValue({ data: [row({ id: '12', workOrderNo: 'WO-0012', cameras: [] })], page: 1, pageSize: 20, total: 1 });
    act(() => live.listeners.get('workorder:changed')?.forEach((l) => l()));
    expect(await screen.findByText('WO-0012', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(within(screen.getByRole('table', { hidden: true })).queryByText('WO-0011')).not.toBeInTheDocument();
    expect(screen.getByTestId('player')).toHaveTextContent('SIM-0001');
    expect(within(screen.getByRole('dialog')).getByText('WO-0011')).toBeInTheDocument();
    expect(player.unmounts).toBe(0);

    await user.click(screen.getByRole('button', { name: 'ปิดจอ' }));
    await waitFor(() => expect(screen.queryByTestId('player')).not.toBeInTheDocument());
  }, 10000);

  it('stays open when the list is replaced by the empty state', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'ดูสด SIM-0001' }));
    expect(await screen.findByTestId('player')).toBeInTheDocument();

    list.mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
    act(() => live.listeners.get('workorder:changed')?.forEach((l) => l()));
    await waitFor(() => expect(screen.queryByRole('table')).not.toBeInTheDocument(), { timeout: 3000 });
    expect(screen.getByTestId('player')).toBeInTheDocument();
    expect(player.unmounts).toBe(0);
  }, 10000);
});

describe('WorkOrdersPage list states', () => {
  it('clearing the search box removes ?q= after a pause', async () => {
    renderPage('/work-orders?q=abc');
    await screen.findByRole('table');
    await userEvent.clear(screen.getByRole('searchbox'));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/work-orders$/));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ page: 1, pageSize: 20 }));
  });

  it('retries a list that failed to load', async () => {
    list.mockRejectedValueOnce(apiError(500, { code: 'INTERNAL_ERROR', message: 'x' }));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'ลองใหม่' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('shows the plain empty state without filters', async () => {
    list.mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
    renderPage();
    expect(await screen.findByText('ยังไม่มีใบงาน')).toBeInTheDocument();
  });

  it('shows a review badge and no team, leader or reference numbers when they are missing', async () => {
    list.mockResolvedValue({
      data: [row({
        needsReview: true, team: null, leader: null,
        booking: { ...row().booking, externalJobNo: null, doNo: null, shNo: null },
      })],
      page: 1, pageSize: 20, total: 1,
    });
    renderPage();
    const table = await screen.findByRole('table');
    expect(within(table).getByText('ควรตรวจสอบ')).toBeInTheDocument();
    expect(within(table).getByText('ยังไม่ระบุทีม')).toBeInTheDocument();
    expect(within(table).queryByText(/สมชาย/)).not.toBeInTheDocument();
    expect(within(table).queryByText(/BK-77|DO-1|SH-1/)).not.toBeInTheDocument();
  });
});
