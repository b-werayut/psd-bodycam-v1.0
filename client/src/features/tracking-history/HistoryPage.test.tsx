import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { cameraSchema } from '@/lib/deviceIdentity';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { formatDayMonth } from '@/lib/time';
import { workOrdersApi, type WorkOrderRow } from '@/features/work-orders/workOrders.api';
import { apiError, renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { gpsExportsApi } from './gpsExports.api';
import { historyApi, type RouteHistory } from './history.api';
import { earliestExportStart } from './gpsExportRange';
import { bangkokInstant, dayWindowOf, bangkokDateOf, rangeFieldsOf, shiftDay } from './historyRange';
import { HistoryPage } from './HistoryPage';

vi.mock('@/components/ui/date-time-picker', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/components/ui/date-time-picker')>();
  const native = await import('@/test/nativeDateTimePicker');
  return {
    DateTimePicker: (props: Parameters<typeof real.DateTimePicker>[0]) =>
      props.id?.startsWith('gps-export-') ? <real.DateTimePicker {...props} /> : <native.DateTimePicker {...props} id={props.id ?? ''} />,
  };
});
vi.mock('@/components/map/MapCanvas', () => ({
  MapCanvas: ({ children }: { children: ReactNode }) => <div data-testid="map">{children}</div>,
}));
vi.mock('./components/RouteLayers', () => ({
  RouteLayers: ({ route, focus }: { route: RouteHistory; focus: [number, number] | null }) => (
    <div data-testid="route" data-focus={JSON.stringify(focus)}>{route.segments.length} segments</div>
  ),
}));
vi.mock('./history.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./history.api')>();
  return { ...actual, historyApi: { devices: vi.fn(), history: vi.fn() } };
});
vi.mock('@/features/work-orders/workOrders.api', () => ({ workOrdersApi: { list: vi.fn() } }));
vi.mock('./gpsExports.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./gpsExports.api')>();
  return { ...actual, gpsExportsApi: { request: vi.fn(), list: vi.fn(), ticket: vi.fn() } };
});

const route = (extra: Partial<RouteHistory> = {}): RouteHistory => ({
  device: { id: '1', code: 'SIM-0001', name: 'กล้องจำลอง 1' },
  from: '2026-11-22T17:00:00.000Z',
  to: '2026-11-23T17:00:00.000Z',
  rules: { stopRadiusM: 50, stopMinMinutes: 5, gapSeconds: 150 },
  pointCount: 41,
  suspectCount: 1,
  staleStartCount: 0,
  spikeCount: 0,
  smoothedCount: 0,
  truncated: false,
  start: { lat: 13.75, lng: 100.5, at: '2026-11-23T01:00:00.000Z' },
  end: { lat: 13.76, lng: 100.5, at: '2026-11-23T01:20:00.000Z' },
  totalDistanceM: 12_350,
  totalDistanceApprox: false,
  segments: [
    [
      [13.75, 100.5],
      [13.76, 100.5],
    ],
  ],
  gaps: [],
  timeline: [
    {
      kind: 'stop',
      index: 1,
      startAt: '2026-11-23T01:00:00.000Z',
      endAt: '2026-11-23T01:10:00.000Z',
      seconds: 600,
      lat: 13.75,
      lng: 100.5,
      noSignalSeconds: 0,
      distanceFromPrevM: 0,
      distanceFromPrevApprox: false,
    },
  ],
  ...extra,
});

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.search}</output>;
}

const renderAt = (search = '', { viewSwitch = false } = {}) =>
  renderWithProviders(
    <MemoryRouter initialEntries={[`/tracking/history${search}`]}>
      <Routes>
        <Route
          path="/tracking/history"
          element={
            <>
              <HistoryPage viewSwitch={viewSwitch} />
              <LocationProbe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );

const today = dayWindowOf(bangkokDateOf(new Date()));
const yesterday = dayWindowOf(shiftDay(bangkokDateOf(new Date()), -1));
const q = (w: { from: string; to: string }, deviceId = '1') =>
  `?deviceId=${deviceId}&from=${encodeURIComponent(w.from)}&to=${encodeURIComponent(w.to)}`;

const todayYmd = bangkokDateOf(new Date());
const d1 = shiftDay(todayYmd, -1);
const d2 = shiftDay(todayYmd, -2);
const night = { from: bangkokInstant('2026-12-07', '20:00')!, to: bangkokInstant('2026-12-08', '06:00')! };
const setField = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const chooseCamera = async (user: ReturnType<typeof userEvent.setup>, code: string) => {
  const camera = screen.getByRole('combobox', { name: 'กล้อง' });
  await waitFor(() => expect(camera).toBeEnabled());
  await user.click(camera);
  await user.click(await screen.findByRole('option', { name: new RegExp(code) }));
};
const workOrder = (id: string, from: string, to: string | null, deviceId = '1'): WorkOrderRow => ({
  id, workOrderNo: `WO-${id}`, title: `ตรวจอาคาร ${id}`, status: 3, needsReview: false,
  team: null, leader: null,
  booking: { id, externalJobNo: null, doNo: null, shNo: null, plannedStartAt: null, plannedEndAt: null, siteName: null, detail: false },
  workWindow: { from, to }, openedAt: from, closedAt: to, lastActivityAt: to, rowVersion: 1,
  cameras: [{ deviceRef: deviceId, deviceId, deviceCode: `SIM-000${deviceId}`, name: null, platformState: 'unknown', platformStatusFetchedAt: null, fromSession: false }],
});

describe('HistoryPage', () => {
  beforeEach(() => {
    signIn(['tracking:history', 'devices:read']);
    vi.mocked(historyApi.devices).mockResolvedValue([
      cameraSchema.parse({ id: '1', deviceCode: 'SIM-0001', name: 'กล้องจำลอง 1' }),
      cameraSchema.parse({ id: '2', deviceCode: 'SIM-0002', name: null }),
    ]);
    vi.mocked(historyApi.history).mockResolvedValue(route());
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [], page: 1, pageSize: 100, total: 0 });
  });
  afterEach(() => {
    signOut();
    vi.clearAllMocks();
  });

  it('asks for a camera and an explicit time range before loading the route', async () => {
    const user = userEvent.setup();
    renderAt();
    expect(screen.getByRole('heading', { name: 'ประวัติเส้นทาง' })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'กำลังโหลดข้อมูล' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('เลือกกล้องเพื่อดูเส้นทาง')).not.toBeInTheDocument();
    expect(await screen.findByText('เลือกกล้องเพื่อดูเส้นทาง')).toBeInTheDocument();
    expect(historyApi.history).not.toHaveBeenCalled();

    await chooseCamera(user, 'SIM-0001');
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue('');
    expect(screen.getByLabelText('สิ้นสุด')).toHaveValue('');
    expect(historyApi.history).not.toHaveBeenCalled();
    setField('เริ่มต้น', `${todayYmd}T00:00`);
    setField('สิ้นสุด', `${shiftDay(todayYmd, 1)}T00:00`);
    await user.click(screen.getByRole('button', { name: 'ดูเส้นทาง' }));
    await waitFor(() => expect(historyApi.history).toHaveBeenCalledTimes(1));
    expect(historyApi.history).toHaveBeenCalledWith('1', today.from, today.to);
    expect(screen.getByTestId('location').textContent).toBe(q(today));
  });

  it('keeps the camera search visible after clicking the map without selecting a camera', async () => {
    const user = userEvent.setup();
    renderAt();
    const camera = screen.getByRole('combobox', { name: 'กล้อง' });
    await waitFor(() => expect(camera).toBeEnabled());
    await user.type(camera, 'ไม่พบกล้องนี้');
    await user.click(screen.getByTestId('map'));
    expect(camera).toHaveValue('ไม่พบกล้องนี้');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByTestId('location').textContent).toBe('');
    expect(historyApi.history).not.toHaveBeenCalled();
    await user.click(camera);
    expect(camera).toHaveValue('ไม่พบกล้องนี้');
    expect(screen.getByRole('listbox')).toHaveTextContent('ไม่พบกล้องที่ตรงกับคำค้นหา');
    await user.clear(camera);
    await user.click(screen.getByRole('option', { name: /SIM-0001/ }));
    expect(camera).toHaveValue('SIM-0001 · กล้องจำลอง 1');
  });

  it('opened as a tab of แผนที่ติดตาม (?view=history), choosing the camera and range keeps that view', async () => {
    const user = userEvent.setup();
    renderAt('?view=history');
    await chooseCamera(user, 'SIM-0001');
    expect(historyApi.history).not.toHaveBeenCalled();
    setField('เริ่มต้น', `${todayYmd}T00:00`);
    setField('สิ้นสุด', `${shiftDay(todayYmd, 1)}T00:00`);
    await user.click(screen.getByRole('button', { name: 'ดูเส้นทาง' }));
    await waitFor(() => expect(historyApi.history).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('location').textContent).toBe(`${q(today)}&view=history`);
  });

  it('the ประวัติเส้นทาง menu has no view tabs, even for a user who may open both views', () => {
    signOut();
    signIn(['tracking:history', 'tracking:view', 'devices:read']);
    renderAt();
    expect(screen.queryByRole('navigation', { name: 'มุมมองแผนที่' })).not.toBeInTheDocument();
  });

  it('as the history tab of แผนที่ติดตาม it shows the tabs (only with tracking:view as well)', () => {
    renderAt('', { viewSwitch: true });
    expect(screen.queryByRole('navigation', { name: 'มุมมองแผนที่' })).not.toBeInTheDocument();
    signOut();
    signIn(['tracking:history', 'tracking:view', 'devices:read']);
    renderAt('', { viewSwitch: true });
    const tabs = screen.getAllByRole('navigation', { name: 'มุมมองแผนที่' })[0];
    expect(within(tabs).getByRole('link', { name: 'ประวัติเส้นทาง' })).toHaveAttribute('aria-current', 'page');
    expect(within(tabs).getByRole('link', { name: 'ตำแหน่งปัจจุบัน' })).toHaveAttribute('href', '/tracking?view=live');
  });

  it('enables range controls only after selecting a camera and disables them again when cleared', async () => {
    const user = userEvent.setup();
    renderAt(q(yesterday, ''));
    const fields = ['เริ่มต้น', 'สิ้นสุด'].map((label) => screen.getByLabelText(label));
    const controls = [...fields, screen.getByRole('button', { name: 'ดูเส้นทาง' })];
    for (const control of controls) expect(control).toBeDisabled();
    expect(historyApi.history).not.toHaveBeenCalled();

    await chooseCamera(user, 'SIM-0001');
    for (const control of controls) expect(control).toBeEnabled();
    await waitFor(() => expect(historyApi.history).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole('button', { name: 'ล้างตัวเลือก' }));
    for (const control of controls) expect(control).toBeDisabled();
    expect(historyApi.history).toHaveBeenCalledTimes(1);
  });

  it('uses the datepicker range without a separate day selector and preserves the map history tab', async () => {
    const user = userEvent.setup();
    renderAt(`${q(today)}&view=history`);
    await screen.findByTestId('route');
    expect(screen.queryByRole('combobox', { name: 'วัน' })).not.toBeInTheDocument();
    setField('เริ่มต้น', `${d1}T00:00`);
    setField('สิ้นสุด', `${todayYmd}T00:00`);
    expect(historyApi.history).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'ดูเส้นทาง' }));
    await waitFor(() => expect(historyApi.history).toHaveBeenLastCalledWith('1', yesterday.from, yesterday.to));
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue(`${d1}T00:00`);
    expect(screen.getByTestId('location')).toHaveTextContent(`${q(yesterday)}&view=history`);
  });

  it('can choose a work period immediately after the camera, then confirms the exact route interval', async () => {
    const user = userEvent.setup();
    signIn(['tracking:history', 'devices:read', 'work-orders:read']);
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [
      workOrder('MATCH', bangkokInstant(d1, '08:30')!, bangkokInstant(d1, '09:30')!),
      workOrder('OUTSIDE', bangkokInstant(d1, '10:00')!, bangkokInstant(d1, '11:00')!),
    ], page: 1, pageSize: 100, total: 2 });
    renderAt();
    const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
    expect(picker).toBeDisabled();
    await chooseCamera(user, 'SIM-0001');
    await waitFor(() => expect(picker).toBeEnabled());
    await user.click(picker);
    expect(screen.getByRole('option', { name: /WO-MATCH/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /WO-OUTSIDE/ })).toBeInTheDocument();
    await user.type(picker, 'ตรวจอาคาร MATCH');
    await user.click(screen.getByRole('option', { name: /WO-MATCH/ }));
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue(`${d1}T08:30`);
    expect(screen.getByLabelText('สิ้นสุด')).toHaveValue(`${d1}T09:30`);
    expect(screen.getByLabelText('เริ่มต้น')).toBeVisible();
    expect(screen.getByLabelText('สิ้นสุด')).toBeVisible();
    expect(workOrdersApi.list).toHaveBeenCalledTimes(1);
    expect(historyApi.history).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'ดูเส้นทาง' }));
    await waitFor(() => expect(historyApi.history).toHaveBeenCalledExactlyOnceWith('1', bangkokInstant(d1, '08:30'), bangkokInstant(d1, '09:30')));
  });

  it('keeps the original search dates when switching work orders and restores them when cleared', async () => {
    const user = userEvent.setup();
    signIn(['tracking:history', 'devices:read', 'work-orders:read']);
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [
      workOrder('MORNING', bangkokInstant(d1, '08:30')!, bangkokInstant(d1, '09:30')!),
      workOrder('AFTERNOON', bangkokInstant(d1, '13:00')!, bangkokInstant(d1, '14:00')!),
    ], page: 1, pageSize: 100, total: 2 });
    renderAt(q(yesterday));
    await screen.findByTestId('route');
    const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
    await waitFor(() => expect(picker).toBeEnabled());
    await user.click(picker);
    await user.click(screen.getByRole('option', { name: /WO-MORNING/ }));
    await user.click(picker);
    await user.click(screen.getByRole('option', { name: /WO-AFTERNOON/ }));
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue(`${d1}T13:00`);
    expect(screen.getByLabelText('สิ้นสุด')).toHaveValue(`${d1}T14:00`);
    expect(historyApi.history).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'ล้างใบงาน' }));
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue(`${d1}T00:00`);
    expect(screen.getByLabelText('สิ้นสุด')).toHaveValue(`${todayYmd}T00:00`);
    expect(screen.queryByText('ช่วงใบงานที่เลือก')).toBeNull();
    expect(workOrdersApi.list).toHaveBeenCalledTimes(1);
  });

  it('a work order fills its whole period even when the typed range covers only part of it, loading only on confirmation', async () => {
    const user = userEvent.setup();
    signIn(['tracking:history', 'devices:read', 'work-orders:read']);
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [
      workOrder('001', bangkokInstant(d2, '23:00')!, bangkokInstant(d1, '06:00')!),
      workOrder('OTHER', bangkokInstant(d1, '08:00')!, bangkokInstant(d1, '09:00')!, '2'),
      workOrder('OLD', bangkokInstant(d2, '08:00')!, bangkokInstant(d2, '09:00')!),
    ], page: 1, pageSize: 100, total: 3 });
    renderAt(q(yesterday));
    await screen.findByTestId('route');
    setField('เริ่มต้น', `${d2}T23:30`);
    setField('สิ้นสุด', `${d1}T05:00`);
    const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
    await waitFor(() => expect(picker).toBeEnabled());
    await user.click(picker);
    expect(screen.queryByRole('option', { name: /WO-OTHER|WO-OLD/ })).not.toBeInTheDocument();
    await user.type(picker, 'ตรวจอาคาร');
    await user.click(await screen.findByRole('option', { name: /WO-001/ }));
    expect(workOrdersApi.list).toHaveBeenCalledWith({ deviceId: '1', page: 1, pageSize: 100 });
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue(`${d2}T23:00`);
    expect(screen.getByLabelText('สิ้นสุด')).toHaveValue(`${d1}T06:00`);
    expect(historyApi.history).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'ดูเส้นทาง' }));
    await waitFor(() => expect(historyApi.history).toHaveBeenLastCalledWith('1', bangkokInstant(d2, '23:00'), bangkokInstant(d1, '06:00')));
    expect(picker).toHaveValue('WO-001 · ตรวจอาคาร 001');
    await user.click(screen.getByRole('button', { name: 'ล้างใบงาน' }));
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue(`${d2}T23:30`);
    expect(screen.getByLabelText('สิ้นสุด')).toHaveValue(`${d1}T05:00`);
    expect(historyApi.history).toHaveBeenCalledTimes(2);
  });

  it('clears the selected work order and filters immediately when editing times or changing camera', async () => {
    const user = userEvent.setup();
    signIn(['tracking:history', 'devices:read', 'work-orders:read']);
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [
      workOrder('001', bangkokInstant(d1, '08:00')!, bangkokInstant(d1, '09:00')!),
    ], page: 1, pageSize: 100, total: 1 });
    renderAt(q(yesterday));
    const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
    await waitFor(() => expect(picker).toBeEnabled());
    await user.click(picker);
    await user.click(await screen.findByRole('option', { name: /WO-001/ }));
    setField('เริ่มต้น', `${d1}T10:00`);
    setField('สิ้นสุด', `${d1}T11:00`);
    expect(picker).toHaveValue('');
    await user.click(picker);
    expect(screen.queryByRole('option', { name: /WO-001/ })).not.toBeInTheDocument();
    expect(screen.getByText('ไม่พบใบงานที่ตรงกับคำค้นหา')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    setField('เริ่มต้น', `${d1}T08:00`);
    await user.click(picker);
    await user.click(await screen.findByRole('option', { name: /WO-001/ }));
    await chooseCamera(user, 'SIM-0002');
    await waitFor(() => expect(workOrdersApi.list).toHaveBeenLastCalledWith({ deviceId: '2', page: 1, pageSize: 100 }));
    expect(picker).toHaveValue('');
  });

  it('filters work orders using the unsubmitted overnight range and excludes touching boundaries', async () => {
    const user = userEvent.setup();
    signIn(['tracking:history', 'devices:read', 'work-orders:read']);
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [
      workOrder('NIGHT', bangkokInstant(d2, '22:00')!, bangkokInstant(d1, '02:00')!),
      workOrder('BEFORE', bangkokInstant(d2, '18:00')!, bangkokInstant(d2, '23:00')!),
      workOrder('AFTER', bangkokInstant(d1, '05:00')!, bangkokInstant(d1, '06:00')!),
    ], page: 1, pageSize: 100, total: 3 });
    renderAt(q(yesterday));
    await screen.findByTestId('route');
    const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
    await waitFor(() => expect(picker).toBeEnabled());
    setField('เริ่มต้น', `${d2}T23:00`);
    setField('สิ้นสุด', `${d1}T05:00`);
    await user.click(picker);
    expect(screen.getByRole('option', { name: /WO-NIGHT/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /WO-BEFORE|WO-AFTER/ })).not.toBeInTheDocument();
    expect(workOrdersApi.list).toHaveBeenCalledTimes(1);
    expect(historyApi.history).toHaveBeenCalledTimes(1);
  });

  it('lets a work-order choice fill missing or invalid custom times', async () => {
    const user = userEvent.setup();
    signIn(['tracking:history', 'devices:read', 'work-orders:read']);
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [workOrder('FIX', bangkokInstant(d1, '08:00')!, bangkokInstant(d1, '09:00')!)], page: 1, pageSize: 100, total: 1 });
    renderAt(q(yesterday));
    const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
    await waitFor(() => expect(picker).toBeEnabled());
    setField('เริ่มต้น', '');
    expect(picker).toBeEnabled();
    setField('เริ่มต้น', `${todayYmd}T01:00`);
    expect(picker).toBeEnabled();
    await user.click(picker);
    await user.click(screen.getByRole('option', { name: /WO-FIX/ }));
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue(`${d1}T08:00`);
    expect(screen.getByLabelText('สิ้นสุด')).toHaveValue(`${d1}T09:00`);
    expect(screen.getByRole('button', { name: 'ดูเส้นทาง' })).toBeEnabled();
  });

  it('ends an open work period at the selection time and preserves seconds', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(`${d1}T10:15:32+07:00`));
      const user = userEvent.setup();
      signIn(['tracking:history', 'devices:read', 'work-orders:read']);
      vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [workOrder('OPEN', bangkokInstant(d1, '10:10:12')!, null)], page: 1, pageSize: 100, total: 1 });
      renderAt('?deviceId=1');
      const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
      await waitFor(() => expect(picker).toBeEnabled());
      await user.click(picker);
      await user.click(screen.getByRole('option', { name: /WO-OPEN/ }));
      expect(screen.getByLabelText('เริ่มต้น')).toHaveValue(`${d1}T10:10:12.000`);
      expect(screen.getByLabelText('สิ้นสุด')).toHaveValue(`${d1}T10:15:32.000`);
      expect(screen.getByLabelText('เริ่มต้น')).toBeVisible();
      expect(screen.getByLabelText('สิ้นสุด')).toBeVisible();
      expect(historyApi.history).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: 'ดูเส้นทาง' }));
      await waitFor(() => expect(historyApi.history).toHaveBeenCalledExactlyOnceWith('1', bangkokInstant(d1, '10:10:12'), bangkokInstant(d1, '10:15:32')));
    } finally { vi.useRealTimers(); }
  });

  it('keeps an open work order selected after its route is shown, whatever the milliseconds of the clock', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(`${d1}T10:15:32.456+07:00`));
      const user = userEvent.setup();
      signIn(['tracking:history', 'devices:read', 'work-orders:read']);
      vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [workOrder('OPEN', `${d1}T03:10:12.789Z`, null)], page: 1, pageSize: 100, total: 1 });
      renderAt('?deviceId=1');
      const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
      await waitFor(() => expect(picker).toBeEnabled());
      await user.click(picker);
      await user.click(screen.getByRole('option', { name: /WO-OPEN/ }));
      await user.click(screen.getByRole('button', { name: 'ดูเส้นทาง' }));
      await waitFor(() => expect(historyApi.history).toHaveBeenCalledOnce());
      expect(picker).toHaveValue('WO-OPEN · ตรวจอาคาร OPEN');
    } finally { vi.useRealTimers(); }
  });

  it('a work period over 35 days fills its whole range and keeps the 35-day map limit', async () => {
    const user = userEvent.setup();
    signIn(['tracking:history', 'devices:read', 'work-orders:read']);
    const d40 = shiftDay(todayYmd, -40);
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [workOrder('LONG', bangkokInstant(d40, '06:00')!, bangkokInstant(d1, '23:00')!)], page: 1, pageSize: 100, total: 1 });
    renderAt('?deviceId=1');
    const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
    await waitFor(() => expect(picker).toBeEnabled());
    await user.click(picker);
    await user.click(screen.getByRole('option', { name: /WO-LONG/ }));
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue(`${d40}T06:00`);
    expect(screen.getByLabelText('สิ้นสุด')).toHaveValue(`${d1}T23:00`);
    expect(screen.getByRole('alert')).toHaveTextContent(/^ช่วงเวลาบนแผนที่ต้องไม่เกิน 35 วัน$/);
    expect(screen.queryByRole('button', { name: 'Export ประวัติเส้นทาง' })).toBeNull();
    expect(screen.getByRole('button', { name: 'ดูเส้นทาง' })).toBeDisabled();
    expect(historyApi.history).not.toHaveBeenCalled();
    setField('เริ่มต้น', `${d1}T00:00`);
    expect(picker).toHaveValue('');
    expect(screen.getByRole('button', { name: 'ดูเส้นทาง' })).toBeEnabled();
  });

  it('does not request work orders without permission', async () => {
    renderAt(q(yesterday));
    await screen.findByTestId('route');
    expect(screen.getByRole('combobox', { name: 'ใบงานของกล้อง' })).toBeDisabled();
    expect(workOrdersApi.list).not.toHaveBeenCalled();
  });

  it('reloads the camera list from its error without leaving the page', async () => {
    const user = userEvent.setup();
    vi.mocked(historyApi.devices).mockRejectedValueOnce(new Error('unavailable'));
    renderAt();
    const alert = (await screen.findByText('โหลดรายชื่อกล้องไม่สำเร็จ')).closest<HTMLElement>('[role="alert"]')!;
    await user.click(within(alert).getByRole('button', { name: 'ลองใหม่' }));
    await waitFor(() => expect(screen.queryByText('โหลดรายชื่อกล้องไม่สำเร็จ')).not.toBeInTheDocument());
    expect(historyApi.devices).toHaveBeenCalledTimes(2);
    await chooseCamera(user, 'SIM-0002');
    expect(screen.getByTestId('location')).toHaveTextContent('deviceId=2');
  });

  it('can retry work orders without fetching the route again', async () => {
    const user = userEvent.setup();
    signIn(['tracking:history', 'devices:read', 'work-orders:read']);
    vi.mocked(workOrdersApi.list).mockRejectedValueOnce(new Error('unavailable'));
    renderAt(q(yesterday));
    await user.click(await screen.findByRole('button', { name: 'ลองโหลดใบงานอีกครั้ง' }));
    await waitFor(() => expect(workOrdersApi.list).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('โหลดใบงานของกล้องไม่สำเร็จ')).not.toBeInTheDocument();
    expect(historyApi.history).toHaveBeenCalledTimes(1);
  });

  it('shows the summary, the route and the timeline of the chosen day', async () => {
    renderAt(q(today));
    expect(await screen.findByTestId('route')).toHaveTextContent('1 segments');
    const summary = within(within(screen.getByRole('complementary')).getByRole('region', { name: 'สรุปเส้นทาง' }));
    expect(summary.getByText('1 แห่ง')).toBeInTheDocument();
    expect(screen.queryByText(/41 จุด/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^จุดแวะที่ 1/ })).toBeInTheDocument();
    expect(summary.getByText('ระยะทางรวม')).toBeInTheDocument();
    expect(summary.getByText(/^12\.4\sกม\.$/)).toBeInTheDocument();
    expect(screen.queryByText('ช่วงไม่มีสัญญาณนับเป็นระยะเส้นตรง')).not.toBeInTheDocument();
    expect(historyApi.history).toHaveBeenCalledTimes(1);
  });

  it('keeps the route and selected event when the panel is hidden and reframes without a new request', async () => {
    const user = userEvent.setup();
    renderAt(q(today));
    const mapRoute = await screen.findByTestId('route');
    const stop = screen.getByRole('button', { name: /^จุดแวะที่ 1/ });
    await user.click(stop);
    expect(stop).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'ซ่อนแผงประวัติเส้นทาง' }));
    const toggle = screen.getByRole('button', { name: 'แสดงแผงประวัติเส้นทาง' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(stop).toHaveAttribute('aria-pressed', 'true');
    expect(mapRoute).toHaveAttribute('data-focus', '[13.75,100.5]');
    await user.click(screen.getByRole('button', { name: 'ดูทั้งเส้นทาง' }));
    expect(stop).toHaveAttribute('aria-pressed', 'false');
    expect(mapRoute).toHaveAttribute('data-focus', 'null');
    expect(historyApi.history).toHaveBeenCalledTimes(1);
  });

  it('slides the panel out while keeping its content mounted and out of the accessibility tree', async () => {
    const user = userEvent.setup();
    renderAt(q(today));
    await screen.findByTestId('route');
    const panel = screen.getByRole('complementary');
    const content = panel.firstElementChild;
    expect(panel).toHaveClass('w-80');
    expect(panel).not.toHaveClass('invisible');

    await user.click(screen.getByRole('button', { name: 'ซ่อนแผงประวัติเส้นทาง' }));
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(panel).toHaveClass('invisible', 'w-0');
    expect(panel).not.toHaveClass('w-80');
    expect(panel.firstElementChild).toBe(content);
    expect(content).toHaveClass('w-80');

    await user.click(screen.getByRole('button', { name: 'แสดงแผงประวัติเส้นทาง' }));
    expect(screen.getByRole('complementary')).toBe(panel);
    expect(panel).not.toHaveClass('invisible');
  });

  it('lists where the route starts and ends above the total and focuses the map on them', async () => {
    const user = userEvent.setup();
    renderAt(q(today));
    await screen.findByTestId('route');
    const region = screen.getByRole('region', { name: 'สรุปเส้นทาง' });
    const [start, end] = within(region).getAllByRole('listitem') as [HTMLElement, HTMLElement];
    expect(start).toHaveTextContent(`จุดเริ่ม${formatDayMonth('2026-11-23T01:00:00.000Z', 'th')} 08:00:00`);
    expect(start).toHaveTextContent('13.750000, 100.500000');
    expect(end).toHaveTextContent(`จุดสิ้นสุด${formatDayMonth('2026-11-23T01:20:00.000Z', 'th')} 08:20:00`);
    expect(end).toHaveTextContent('13.760000, 100.500000');
    expect(within(end).getByRole('button', { name: 'คัดลอกพิกัด จุดสิ้นสุด' })).toBeInTheDocument();
    expect(end.compareDocumentPosition(within(region).getByText('ระยะทางรวม')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(within(end).getByRole('button', { name: /^จุดสิ้นสุด/ }));
    expect(screen.getByTestId('route')).toHaveAttribute('data-focus', '[13.76,100.5]');
    await user.click(within(start).getByRole('button', { name: /^จุดเริ่ม/ }));
    expect(screen.getByTestId('route')).toHaveAttribute('data-focus', '[13.75,100.5]');
  });

  it('keeps both date/time fields visible without a disclosure before and after showing the edited route', async () => {
    const user = userEvent.setup();
    renderAt(q(yesterday));
    await screen.findByTestId('route');
    expect(screen.queryByRole('button', { name: 'ปรับช่วงเวลา' })).toBeNull();
    expect(screen.getByLabelText('เริ่มต้น')).toBeVisible();
    expect(screen.getByLabelText('สิ้นสุด')).toBeVisible();
    setField('เริ่มต้น', `${d1}T08:00`);
    expect(screen.getByText('ช่วงเวลาที่กรอกยังไม่ได้โหลด กด ดูเส้นทาง')).toBeVisible();
    expect(screen.getByText(`ช่วงที่แสดง ${formatDayMonth(yesterday.from, 'th')} 00:00 – ${formatDayMonth(yesterday.to, 'th')} 00:00`)).toBeVisible();
    expect(historyApi.history).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'ดูเส้นทาง' }));
    await waitFor(() => expect(historyApi.history).toHaveBeenLastCalledWith('1', bangkokInstant(d1, '08:00'), yesterday.to));
    expect(screen.getByLabelText('เริ่มต้น')).toBeVisible();
    expect(screen.getByLabelText('สิ้นสุด')).toBeVisible();
  });

  it('opens the mobile route panel and closes it when focusing a timeline stop', async () => {
    const user = userEvent.setup();
    renderAt(q(today));
    await screen.findByTestId('route');
    await user.click(screen.getByRole('button', { name: 'ตัวเลือกและลำดับเส้นทาง' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('เริ่มต้น')).toHaveValue(`${todayYmd}T00:00`);
    await user.click(within(dialog).getByRole('button', { name: /^จุดแวะที่ 1/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByTestId('route')).toHaveAttribute('data-focus', '[13.75,100.5]');
    expect(historyApi.history).toHaveBeenCalledTimes(1);
  });

  it('a total that crosses a no-signal stretch is marked approximate', async () => {
    vi.mocked(historyApi.history).mockResolvedValueOnce(route({ totalDistanceApprox: true }));
    renderAt(q(today));
    expect(await screen.findByText(/^≈ 12\.4\sกม\.$/)).toBeInTheDocument();
    expect(screen.queryByText('ช่วงไม่มีสัญญาณนับเป็นระยะเส้นตรง')).not.toBeInTheDocument();
    expect(screen.queryByText(/ไม่นำจุดผิดปกติ/)).not.toBeInTheDocument();
  });

  it('editing the fields does not load; Show route loads the Bangkok window', async () => {
    const user = userEvent.setup();
    renderAt(q(today));
    await screen.findByTestId('route');
    setField('เริ่มต้น', `${d2}T20:00`);
    setField('สิ้นสุด', `${d1}T06:00`);
    expect(historyApi.history).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'ดูเส้นทาง' }));
    await waitFor(() => expect(historyApi.history).toHaveBeenCalledTimes(2));
    expect(historyApi.history).toHaveBeenLastCalledWith('1', bangkokInstant(d2, '20:00'), bangkokInstant(d1, '06:00'));
  });

  it('a combined date and time range preserves seconds when loading the route', async () => {
    const user = userEvent.setup();
    renderAt(q(yesterday));
    await screen.findByTestId('route');
    setField('เริ่มต้น', `${d2}T20:00:15`);
    setField('สิ้นสุด', `${d1}T06:00:45`);
    expect(historyApi.history).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'ดูเส้นทาง' }));
    await waitFor(() => expect(historyApi.history).toHaveBeenCalledTimes(2));
    expect(historyApi.history).toHaveBeenLastCalledWith('1', `${d2}T13:00:15.000Z`, `${d2}T23:00:45.000Z`);
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue(`${d2}T20:00:15.000`);
    expect(screen.getByLabelText('สิ้นสุด')).toHaveValue(`${d1}T06:00:45.000`);
  });

  it('marks the field to fix: over 35 days, reversed or missing end, missing or future start', async () => {
    renderAt(q(today));
    await screen.findByTestId('route');
    const show = screen.getByRole('button', { name: 'ดูเส้นทาง' });
    const start = () => screen.getByLabelText('เริ่มต้น');
    const end = () => screen.getByLabelText('สิ้นสุด');
    const d36 = shiftDay(todayYmd, -36);
    const tomorrow = shiftDay(todayYmd, 1);

    setField('เริ่มต้น', `${d36}T00:00`);
    setField('สิ้นสุด', `${d1}T00:01`);
    expect(show).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent(/^ช่วงเวลาบนแผนที่ต้องไม่เกิน 35 วัน$/);
    expect(end()).toHaveAttribute('aria-invalid', 'true');
    expect(end()).toHaveAccessibleDescription('ช่วงเวลาบนแผนที่ต้องไม่เกิน 35 วัน');
    expect(start()).not.toHaveAttribute('aria-invalid');

    setField('สิ้นสุด', `${d1}T00:00`);
    expect(show).toBeEnabled();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(end()).not.toHaveAttribute('aria-invalid');

    setField('เริ่มต้น', `${d2}T20:00`);
    setField('สิ้นสุด', `${d2}T06:00`);
    expect(show).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('เวลาสิ้นสุดต้องหลังเวลาเริ่ม');
    expect(end()).toHaveAttribute('aria-invalid', 'true');

    setField('สิ้นสุด', '');
    expect(screen.getByRole('alert')).toHaveTextContent('กรอกวันและเวลาให้ครบ');
    expect(end()).toHaveAttribute('aria-invalid', 'true');
    expect(start()).not.toHaveAttribute('aria-invalid');

    setField('สิ้นสุด', `${d1}T06:00`);
    setField('เริ่มต้น', '');
    expect(show).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('กรอกวันและเวลาให้ครบ');
    expect(start()).toHaveAttribute('aria-invalid', 'true');
    expect(start()).toHaveAccessibleDescription('กรอกวันและเวลาให้ครบ');
    expect(end()).not.toHaveAttribute('aria-invalid');

    setField('เริ่มต้น', `${tomorrow}T00:00`);
    setField('สิ้นสุด', `${tomorrow}T01:00`);
    expect(screen.getByRole('alert')).toHaveTextContent('เวลาเริ่มต้องไม่อยู่ในอนาคต');
    expect(start()).toHaveAttribute('aria-invalid', 'true');
  });

  it('limits the end picker to 35 days after the start and never past now', async () => {
    renderAt(q(today));
    await screen.findByTestId('route');
    const d40 = shiftDay(todayYmd, -40);
    setField('เริ่มต้น', `${d40}T08:30`);
    expect(screen.getByLabelText('สิ้นสุด')).toHaveAttribute('min', `${d40}T08:30`);
    expect(screen.getByLabelText('สิ้นสุด')).toHaveAttribute('max', `${shiftDay(d40, 35)}T08:30`);
    setField('เริ่มต้น', `${d1}T08:30`);
    expect(screen.getByLabelText('สิ้นสุด')).toHaveAttribute('max', screen.getByLabelText('เริ่มต้น').getAttribute('max'));
  });

  it('adds the year to the loaded range and timeline when the window spans two years', async () => {
    const newYear = { from: bangkokInstant('2025-12-31', '20:00')!, to: bangkokInstant('2026-01-01', '06:00')! };
    vi.mocked(historyApi.history).mockResolvedValue(route({
      from: newYear.from,
      to: newYear.to,
      start: { lat: 13.75, lng: 100.5, at: '2025-12-31T14:00:00.000Z' },
      end: { lat: 13.76, lng: 100.5, at: '2025-12-31T22:00:00.000Z' },
      timeline: [{
        kind: 'gap', startAt: '2025-12-31T16:30:00.000Z', endAt: '2025-12-31T17:20:00.000Z', seconds: 3000,
        from: { lat: 13.75, lng: 100.5 }, to: { lat: 13.76, lng: 100.5 }, distanceM: 100,
      }],
    }));
    renderAt(q(newYear));
    expect(await screen.findByText(/^ไม่มีสัญญาณ 31\sธ\.ค\.\s2568\s23:30–1\sม\.ค\.\s2569\s00:20 \(50\sนาที\)$/)).toBeInTheDocument();
    expect(screen.getByText(/^ช่วงที่แสดง 31\sธ\.ค\.\s2568\s20:00 – 1\sม\.ค\.\s2569\s06:00$/)).toBeInTheDocument();
  });

  it('the loaded range is named under the fields', async () => {
    renderAt(q(night));
    await screen.findByTestId('route');
    const from = `${formatDayMonth(night.from, 'th')} 20:00`;
    const to = `${formatDayMonth(night.to, 'th')} 06:00`;
    expect(screen.getByText(`ช่วงที่แสดง ${from} – ${to}`)).toBeInTheDocument();
  });

  it('an edited range that is not loaded yet says so until Show route', async () => {
    const user = userEvent.setup();
    renderAt(q(yesterday));
    await screen.findByTestId('route');
    expect(screen.queryByText('ช่วงเวลาที่กรอกยังไม่ได้โหลด กด ดูเส้นทาง')).not.toBeInTheDocument();

    setField('เริ่มต้น', `${d1}T08:00`);
    expect(screen.getByText('ช่วงเวลาที่กรอกยังไม่ได้โหลด กด ดูเส้นทาง')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'ดูเส้นทาง' }));
    await waitFor(() => expect(screen.queryByText('ช่วงเวลาที่กรอกยังไม่ได้โหลด กด ดูเส้นทาง')).not.toBeInTheDocument());
  });

  it('Show route on the range already loaded loads it again (retry / refresh)', async () => {
    const user = userEvent.setup();
    renderAt(q(today));
    await screen.findByTestId('route');
    await user.click(screen.getByRole('button', { name: 'ดูเส้นทาง' }));
    await waitFor(() => expect(historyApi.history).toHaveBeenCalledTimes(2));
    expect(historyApi.history).toHaveBeenLastCalledWith('1', today.from, today.to);
  });

  it('clears the camera, selected work period, times and rendered route while preserving the map history view', async () => {
    const user = userEvent.setup();
    signIn(['tracking:history', 'devices:read', 'work-orders:read']);
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [workOrder('CLEAR', bangkokInstant(d1, '08:00')!, bangkokInstant(d1, '09:00')!)], page: 1, pageSize: 100, total: 1 });
    renderAt(`${q(yesterday)}&view=history`);
    await screen.findByTestId('route');
    const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
    await waitFor(() => expect(picker).toBeEnabled());
    await user.click(picker);
    await user.click(screen.getByRole('option', { name: /WO-CLEAR/ }));
    expect(screen.getByLabelText('เริ่มต้น')).toBeVisible();
    expect(screen.getByText(/ระยะทางรวม/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ล้างข้อมูล' }));
    expect(screen.getByRole('combobox', { name: 'กล้อง' })).toHaveValue('');
    expect(picker).toHaveValue('');
    expect(picker).toBeDisabled();
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue('');
    expect(screen.getByLabelText('สิ้นสุด')).toHaveValue('');
    expect(screen.queryByTestId('route')).toBeNull();
    expect(screen.queryByText('ช่วงใบงานที่เลือก')).toBeNull();
    expect(screen.queryByText(/ระยะทางรวม/)).toBeNull();
    expect(screen.getByTestId('location')).toHaveTextContent('?view=history');
    expect(screen.getByRole('button', { name: 'ดูเส้นทาง' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'ล้างข้อมูล' })).toBeDisabled();
    expect(historyApi.history).toHaveBeenCalledTimes(1);
  });

  it('clears an incomplete draft before any history has been loaded', async () => {
    const user = userEvent.setup();
    renderAt('?deviceId=1');
    setField('เริ่มต้น', `${d1}T08:00`);
    await user.click(screen.getByRole('button', { name: 'ล้างข้อมูล' }));
    expect(screen.getByTestId('location')).toBeEmptyDOMElement();
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue('');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(historyApi.history).not.toHaveBeenCalled();
    await chooseCamera(user, 'SIM-0001');
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue('');
    expect(screen.getByLabelText('สิ้นสุด')).toHaveValue('');
    expect(historyApi.history).not.toHaveBeenCalled();
  });

  it('does not restore cleared route data when an earlier request finishes', async () => {
    const user = userEvent.setup();
    let finish: (value: RouteHistory) => void = () => {};
    const pendingRoute = new Promise<RouteHistory>((resolve) => { finish = resolve; });
    vi.mocked(historyApi.history).mockReturnValueOnce(pendingRoute);
    renderAt(q(yesterday));
    await waitFor(() => expect(historyApi.history).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole('button', { name: 'ล้างข้อมูล' }));
    await act(async () => { finish(route()); await pendingRoute; });
    expect(screen.queryByTestId('route')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'กล้อง' })).toHaveValue('');
    expect(screen.getByTestId('location')).toBeEmptyDOMElement();
  });

  it('clears an earlier history error without retrying the request', async () => {
    const user = userEvent.setup();
    vi.mocked(historyApi.history).mockRejectedValueOnce(apiError(500, { code: 'SERVER_ERROR', message: 'โหลดเส้นทางไม่สำเร็จ' }));
    renderAt(q(yesterday));
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'ล้างข้อมูล' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(historyApi.history).toHaveBeenCalledTimes(1);
    expect(screen.getByText('เลือกกล้องเพื่อดูเส้นทาง')).toBeInTheDocument();
  });

  it('changing camera loads the edited range when it is valid', async () => {
    const user = userEvent.setup();
    renderAt(q(today));
    await screen.findByTestId('route');
    setField('เริ่มต้น', `${d2}T20:00`);
    setField('สิ้นสุด', `${d1}T06:00`);
    await chooseCamera(user, 'SIM-0002');
    await waitFor(() =>
      expect(historyApi.history).toHaveBeenLastCalledWith('2', bangkokInstant(d2, '20:00'), bangkokInstant(d1, '06:00')),
    );
    expect(historyApi.history).toHaveBeenCalledTimes(2);
  });

  it('changing camera with an invalid edited range loads the loaded range and resets the fields', async () => {
    const user = userEvent.setup();
    renderAt(q(today));
    await screen.findByTestId('route');
    setField('เริ่มต้น', '');
    await chooseCamera(user, 'SIM-0002');
    await waitFor(() => expect(historyApi.history).toHaveBeenLastCalledWith('2', today.from, today.to));
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue(`${todayYmd}T00:00`);
  });

  it('timeline rows carry the day when the window spans days', async () => {
    const { unmount } = renderAt(q(night));
    expect(await screen.findByRole('button', { name: /จุดแวะที่ 1 · 23 พ\.ย\. 08:00/ })).toBeInTheDocument();
    unmount();

    renderAt(q(today));
    expect(await screen.findByRole('button', { name: /จุดแวะที่ 1 · 08:00/ })).toBeInTheDocument();
  });

  it('an empty day and a truncated day say so', async () => {
    vi.mocked(historyApi.history).mockResolvedValueOnce(route({ pointCount: 0, segments: [], timeline: [], start: null, end: null }));
    const { unmount } = renderAt(q(today));
    expect(await screen.findByText('ไม่มีข้อมูลตำแหน่งของกล้องนี้ในช่วงที่เลือก')).toBeInTheDocument();
    unmount();

    vi.mocked(historyApi.history).mockResolvedValueOnce(route({ truncated: true }));
    renderAt(q(today, '2'));
    expect(await screen.findByText(/ข้อมูลมากเกินไป/)).toBeInTheDocument();
  });

  it('hides the export button without tracking:export', async () => {
    renderAt(q(yesterday));
    await screen.findByTestId('route');
    expect(screen.queryByRole('button', { name: /export|excel/i })).toBeNull();
  });

  it('shows one export button that stays enabled whatever the typed range is', async () => {
    signIn(['tracking:history', 'devices:read', 'tracking:export']);
    renderAt('?deviceId=1');
    const exportButton = screen.getByRole('button', { name: /export|excel/i });
    expect(exportButton).toHaveAccessibleName('Export ประวัติเส้นทาง');
    expect(exportButton).toBeEnabled();
    setField('เริ่มต้น', `${d1}T08:00`);
    expect(exportButton).toBeEnabled();
    setField('สิ้นสุด', `${d1}T06:00`);
    expect(exportButton).toBeEnabled();
    setField('สิ้นสุด', `${d1}T17:00`);
    expect(exportButton).toBeEnabled();
  });

  it('opens an empty export form before a camera or time range is chosen', async () => {
    const user = userEvent.setup();
    signIn(['tracking:history', 'devices:read', 'tracking:export']);
    vi.mocked(gpsExportsApi.list).mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
    renderAt('');
    await user.click(screen.getByRole('button', { name: 'Export ประวัติเส้นทาง' }));
    const dialog = await screen.findByRole('dialog', { name: 'Export ประวัติเส้นทาง (Excel)' });
    expect(await within(dialog).findByRole('checkbox', { name: /SIM-0001/ })).not.toBeChecked();
    expect(within(dialog).getByRole('button', { name: 'สร้างไฟล์' })).toBeDisabled();
    expect(historyApi.history).not.toHaveBeenCalled();
  });

  it('exports exact Bangkok times selected through both date pickers', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(bangkokInstant(todayYmd, '12:00')!));
    try {
      const user = userEvent.setup();
      signIn(['tracking:history', 'devices:read', 'tracking:export']);
      vi.mocked(gpsExportsApi.list).mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
      vi.mocked(gpsExportsApi.request).mockResolvedValue({
        id: '9', status: 1, progress: 0, fromDate: d1, toDate: d1, deviceCount: 1, rowCount: null,
        fileName: null, fileSizeBytes: null, requestedAt: today.from, expiresAt: null, errorMessage: null,
      });
      renderAt(q(yesterday));
      await screen.findByTestId('route');
      await user.click(screen.getByRole('button', { name: 'Export ประวัติเส้นทาง' }));
      const dialog = await screen.findByRole('dialog', { name: 'Export ประวัติเส้นทาง (Excel)' });
      expect(within(dialog).getByRole('checkbox', { name: /SIM-0001/ })).toBeChecked();
      expect(within(dialog).getByRole('heading', { name: 'Export ประวัติเส้นทาง (Excel)' })).toHaveFocus();

      await user.click(within(dialog).getByRole('button', { name: 'วันและเวลาเริ่มต้น' }));
      await user.selectOptions(screen.getByRole('combobox', { name: 'ชั่วโมง' }), '09');
      await user.keyboard('{Escape}');
      expect(dialog).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'วันและเวลาเริ่มต้น' })).toHaveTextContent('00:00');
      await user.click(within(dialog).getByRole('button', { name: 'วันและเวลาเริ่มต้น' }));
      await user.selectOptions(screen.getByRole('combobox', { name: 'ชั่วโมง' }), '09');
      await user.click(screen.getByRole('button', { name: 'ยืนยัน' }));
      expect(within(dialog).getByRole('button', { name: 'วันและเวลาเริ่มต้น' })).toHaveTextContent('09:00');
      await user.click(within(dialog).getByRole('button', { name: 'วันและเวลาสิ้นสุด' }));
      await user.selectOptions(screen.getByRole('combobox', { name: 'ชั่วโมง' }), '01');
      await user.click(screen.getByRole('button', { name: 'ยืนยัน' }));
      await user.click(within(dialog).getByRole('button', { name: 'สร้างไฟล์' }));
      await waitFor(() => expect(gpsExportsApi.request).toHaveBeenCalledWith({
        deviceIds: ['1'], startAt: bangkokInstant(d1, '09:00'), endAt: bangkokInstant(todayYmd, '01:00'),
      }));
      expect(historyApi.history).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it('asks for both export times when no history range was loaded', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T05:00:00Z'));
    try {
      const user = userEvent.setup();
      signIn(['tracking:history', 'devices:read', 'tracking:export']);
      vi.mocked(gpsExportsApi.list).mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
      vi.mocked(gpsExportsApi.request).mockResolvedValue({
        id: '9', status: 1, progress: 0, fromDate: '2026-12-08', toDate: '2026-12-08', deviceCount: 1, rowCount: null,
        fileName: null, fileSizeBytes: null, requestedAt: '2026-12-08T05:00:00.000Z', expiresAt: null, errorMessage: null,
      });
      renderAt('?deviceId=1');
      const day = () => {
        const button = document.querySelector<HTMLElement>(`[data-day="${new Date('2026-12-08T12:00:00').toLocaleDateString()}"]`);
        if (!button) throw new Error('8 Dec 2026 is not displayed');
        return button;
      };

      await user.click(screen.getByRole('button', { name: 'Export ประวัติเส้นทาง' }));
      const dialog = await screen.findByRole('dialog', { name: 'Export ประวัติเส้นทาง (Excel)' });
      const create = within(dialog).getByRole('button', { name: 'สร้างไฟล์' });
      expect(within(dialog).getByRole('button', { name: 'วันและเวลาเริ่มต้น' })).toHaveTextContent('เลือกวันและเวลา');
      expect(within(dialog).getByRole('button', { name: 'วันและเวลาสิ้นสุด' })).toHaveTextContent('เลือกวันและเวลา');
      await waitFor(() => expect(within(dialog).getByRole('checkbox', { name: /SIM-0001/ })).toBeChecked());
      expect(create).toBeDisabled();

      await user.click(within(dialog).getByRole('button', { name: 'วันและเวลาเริ่มต้น' }));
      await user.click(day());
      await user.click(screen.getByRole('button', { name: 'ยืนยัน' }));
      await user.click(within(dialog).getByRole('button', { name: 'วันและเวลาสิ้นสุด' }));
      await user.click(day());
      await user.selectOptions(screen.getByRole('combobox', { name: 'ชั่วโมง' }), '11');
      await user.click(screen.getByRole('button', { name: 'ยืนยัน' }));
      await waitFor(() => expect(create).toBeEnabled());
      await user.click(create);
      await waitFor(() => expect(gpsExportsApi.request).toHaveBeenCalledWith({
        deviceIds: ['1'], startAt: bangkokInstant('2026-12-08', '00:00'), endAt: bangkokInstant('2026-12-08', '11:00'),
      }));
      expect(historyApi.history).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a 400 INVALID_RANGE shows the server message', async () => {
    vi.mocked(historyApi.history).mockRejectedValue(
      apiError(400, { statusCode: 400, code: 'INVALID_RANGE', message: 'ดูประวัติเส้นทางได้ครั้งละไม่เกิน 24 ชั่วโมง' }),
    );
    renderAt(q(today));
    expect(await screen.findByText('ดูประวัติเส้นทางได้ครั้งละไม่เกิน 24 ชั่วโมง')).toBeInTheDocument();
  });
});

describe('HistoryPage edge cases', () => {
  beforeEach(() => {
    signIn(['tracking:history', 'devices:read']);
    vi.mocked(historyApi.devices).mockResolvedValue([
      cameraSchema.parse({ id: '1', deviceCode: 'SIM-0001', name: 'กล้องจำลอง 1' }),
      cameraSchema.parse({ id: '2', deviceCode: 'SIM-0002', name: null }),
    ]);
    vi.mocked(historyApi.history).mockResolvedValue(route());
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [], page: 1, pageSize: 100, total: 0 });
  });
  afterEach(() => {
    signOut();
    vi.clearAllMocks();
  });

  it('a link with a start but no end asks for a range and loads nothing', async () => {
    renderAt(`?deviceId=1&from=${encodeURIComponent(today.from)}`);
    expect(await screen.findByText('เลือกช่วงเวลาเพื่อดูเส้นทาง')).toBeInTheDocument();
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue('');
    expect(historyApi.history).not.toHaveBeenCalled();
  });

  it('clearing the camera before any range is chosen leaves an empty search', async () => {
    const user = userEvent.setup();
    renderAt('?deviceId=1');
    const camera = screen.getByRole('combobox', { name: 'กล้อง' });
    await waitFor(() => expect(camera).toHaveValue('SIM-0001 · กล้องจำลอง 1'));
    await user.click(screen.getAllByRole('button', { name: 'ล้างตัวเลือก' })[0]);
    expect(screen.getByTestId('location').textContent).toBe('');
    expect(await screen.findByText('เลือกกล้องเพื่อดูเส้นทาง')).toBeInTheDocument();
  });

  it('leaves out work orders that have no work period yet', async () => {
    const user = userEvent.setup();
    signIn(['tracking:history', 'devices:read', 'work-orders:read']);
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [
      { ...workOrder('PLANNED', bangkokInstant(d1, '08:30')!, null), workWindow: null },
      workOrder('LATER', bangkokInstant(shiftDay(todayYmd, 1), '08:30')!, null),
      workOrder('DONE', bangkokInstant(d1, '08:30')!, bangkokInstant(d1, '09:30')!),
    ], page: 1, pageSize: 100, total: 3 });
    renderAt('?deviceId=1');
    const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
    await waitFor(() => expect(picker).toBeEnabled());
    await user.click(picker);
    expect(screen.getByRole('option', { name: /WO-DONE/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /WO-PLANNED|WO-LATER/ })).not.toBeInTheDocument();
  });

  it('starts a work period older than the kept GPS data at the oldest kept time', async () => {
    const user = userEvent.setup();
    signIn(['tracking:history', 'devices:read', 'work-orders:read']);
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [
      workOrder('ANCIENT', bangkokInstant(shiftDay(todayYmd, -200), '08:00')!, bangkokInstant(shiftDay(todayYmd, -88), '09:00')!),
    ], page: 1, pageSize: 100, total: 1 });
    renderAt('?deviceId=1');
    const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
    await waitFor(() => expect(picker).toBeEnabled());
    await user.click(picker);
    await user.click(screen.getByRole('option', { name: /WO-ANCIENT/ }));
    const oldest = rangeFieldsOf({ from: earliestExportStart(new Date()).toISOString(), to: earliestExportStart(new Date()).toISOString() });
    expect(screen.getByLabelText('เริ่มต้น')).toHaveValue(`${oldest.startDate}T${oldest.startTime}`);
    expect(screen.getByLabelText('สิ้นสุด')).toHaveValue(`${shiftDay(todayYmd, -88)}T09:00`);
  });

  it('opens Export Excel with the typed times before the route is shown, widened to whole minutes', async () => {
    const user = userEvent.setup();
    signIn(['tracking:history', 'devices:read', 'tracking:export']);
    vi.mocked(gpsExportsApi.list).mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
    vi.mocked(gpsExportsApi.request).mockResolvedValue({
      id: '9', status: 1, progress: 0, fromDate: d1, toDate: d1, deviceCount: 1, rowCount: null,
      fileName: null, fileSizeBytes: null, requestedAt: today.from, expiresAt: null, errorMessage: null,
    });
    renderAt('?deviceId=1');
    setField('เริ่มต้น', `${d2}T08:15:20`);
    setField('สิ้นสุด', `${d1}T17:40:05`);
    await user.click(screen.getByRole('button', { name: 'Export ประวัติเส้นทาง' }));
    const dialog = await screen.findByRole('dialog', { name: 'Export ประวัติเส้นทาง (Excel)' });
    await waitFor(() => expect(within(dialog).getByRole('checkbox', { name: /SIM-0001/ })).toBeChecked());
    await user.click(within(dialog).getByRole('button', { name: 'สร้างไฟล์' }));
    await waitFor(() => expect(gpsExportsApi.request).toHaveBeenCalledWith({
      deviceIds: ['1'], startAt: bangkokInstant(d2, '08:15'), endAt: bangkokInstant(d1, '17:41'),
    }));
    expect(historyApi.history).not.toHaveBeenCalled();
  });

  it('opens Export Excel with the shown range when the typed range is reversed', async () => {
    const user = userEvent.setup();
    signIn(['tracking:history', 'devices:read', 'tracking:export']);
    vi.mocked(gpsExportsApi.list).mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
    vi.mocked(gpsExportsApi.request).mockResolvedValue({
      id: '9', status: 1, progress: 0, fromDate: d1, toDate: d1, deviceCount: 1, rowCount: null,
      fileName: null, fileSizeBytes: null, requestedAt: today.from, expiresAt: null, errorMessage: null,
    });
    renderAt(q(yesterday));
    await screen.findByTestId('route');
    setField('เริ่มต้น', `${d1}T20:00`);
    setField('สิ้นสุด', `${d1}T06:00`);
    await user.click(screen.getByRole('button', { name: 'Export ประวัติเส้นทาง' }));
    const dialog = await screen.findByRole('dialog', { name: 'Export ประวัติเส้นทาง (Excel)' });
    await waitFor(() => expect(within(dialog).getByRole('checkbox', { name: /SIM-0001/ })).toBeChecked());
    await user.click(within(dialog).getByRole('button', { name: 'สร้างไฟล์' }));
    await waitFor(() => expect(gpsExportsApi.request).toHaveBeenCalledWith({
      deviceIds: ['1'], startAt: yesterday.from, endAt: yesterday.to,
    }));
  });

  it('offers Export Excel for a work period over 35 days and exports its whole range', async () => {
    const user = userEvent.setup();
    signIn(['tracking:history', 'devices:read', 'work-orders:read', 'tracking:export']);
    const d40 = shiftDay(todayYmd, -40);
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [workOrder('LONG', bangkokInstant(d40, '06:00')!, bangkokInstant(d1, '23:00')!)], page: 1, pageSize: 100, total: 1 });
    vi.mocked(gpsExportsApi.list).mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
    vi.mocked(gpsExportsApi.request).mockResolvedValue({
      id: '9', status: 1, progress: 0, fromDate: d1, toDate: d1, deviceCount: 1, rowCount: null,
      fileName: null, fileSizeBytes: null, requestedAt: today.from, expiresAt: null, errorMessage: null,
    });
    renderAt('?deviceId=1');
    const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
    await waitFor(() => expect(picker).toBeEnabled());
    await user.click(picker);
    await user.click(screen.getByRole('option', { name: /WO-LONG/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('ช่วงเวลาบนแผนที่ต้องไม่เกิน 35 วัน ช่วงที่ยาวกว่านี้ใช้ Export Excel');
    expect(screen.getByRole('button', { name: 'ดูเส้นทาง' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Export ประวัติเส้นทาง' }));
    const dialog = await screen.findByRole('dialog', { name: 'Export ประวัติเส้นทาง (Excel)' });
    await waitFor(() => expect(within(dialog).getByRole('checkbox', { name: /SIM-0001/ })).toBeChecked());
    await user.click(within(dialog).getByRole('button', { name: 'สร้างไฟล์' }));
    await waitFor(() => expect(gpsExportsApi.request).toHaveBeenCalledWith({
      deviceIds: ['1'], startAt: bangkokInstant(d40, '06:00'), endAt: bangkokInstant(d1, '23:00'),
    }));
    expect(historyApi.history).not.toHaveBeenCalled();
  });

  it('draws a hairline between the timeline rows', async () => {
    renderAt(q(today));
    await screen.findByTestId('route');
    expect(screen.getByRole('list', { name: 'ลำดับเหตุการณ์' })).toHaveClass('divide-y', 'divide-border', 'border-y', 'border-border');
  });

  it('copies the coordinates of a timeline stop', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderAt(q(today));
    await screen.findByTestId('route');
    const timeline = within(screen.getByRole('list', { name: 'ลำดับเหตุการณ์' }));
    expect(timeline.getByText('13.750000, 100.500000')).toBeInTheDocument();
    await user.click(timeline.getByRole('button', { name: 'คัดลอกพิกัด จุดแวะที่ 1' }));
    expect(writeText).toHaveBeenCalledWith('13.750000, 100.500000');
    expect(await screen.findByText('คัดลอกพิกัดแล้ว')).toBeInTheDocument();
    expect(screen.getByTestId('route')).toHaveAttribute('data-focus', 'null');
  });

  it('lists no-signal gaps, distances between stops and silent minutes in the timeline', async () => {
    vi.mocked(historyApi.history).mockResolvedValue(route({
      timeline: [
        {
          kind: 'stop', index: 1, startAt: '2026-11-23T01:00:00.000Z', endAt: '2026-11-23T01:10:00.000Z', seconds: 600,
          lat: 13.75, lng: 100.5, noSignalSeconds: 0, distanceFromPrevM: 0, distanceFromPrevApprox: false,
        },
        {
          kind: 'gap', startAt: '2026-11-23T01:30:00.000Z', endAt: '2026-11-23T02:30:00.000Z', seconds: 3600,
          from: { lat: 13.76, lng: 100.5 }, to: { lat: 13.79, lng: 100.6 }, distanceM: 1200,
        },
        {
          kind: 'stop', index: 2, startAt: '2026-11-23T02:40:00.000Z', endAt: '2026-11-23T02:50:00.000Z', seconds: 600,
          lat: 13.79, lng: 100.6, noSignalSeconds: 120, distanceFromPrevM: 500, distanceFromPrevApprox: false,
        },
      ],
    }));
    renderAt(q(today));
    const gap = await screen.findByText(/^ไม่มีสัญญาณ .*\(1\sชม\.\)$/);
    expect(gap).toHaveClass('text-muted-foreground');
    expect(screen.getByText(/^ระยะเส้นตรง/)).toBeInTheDocument();
    expect(screen.getByText(/^ห่างจากจุดแวะก่อนหน้า/)).toBeInTheDocument();
    expect(screen.getByText('ไม่มีสัญญาณ 2 นาที')).toBeInTheDocument();
    expect(screen.getByText(/^จุดแวะที่ 1/)).not.toHaveClass('text-muted-foreground');
    const timeline = within(screen.getByRole('list', { name: 'ลำดับเหตุการณ์' }));
    expect(timeline.getAllByRole('button', { name: /^คัดลอกพิกัด/ }).map((button) => button.getAttribute('aria-label')))
      .toEqual(['คัดลอกพิกัด จุดแวะที่ 1', 'คัดลอกพิกัด จุดแวะที่ 2']);
    expect(timeline.getByText('13.790000, 100.600000')).toBeInTheDocument();
    expect(timeline.queryByText('13.760000, 100.500000')).toBeNull();
  });
});
