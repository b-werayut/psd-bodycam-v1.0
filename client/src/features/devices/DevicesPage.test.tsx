import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { StrictMode, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiError, renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { watchTableScroll } from '@/test/tableScroll';
import { DevicesPage } from './DevicesPage';
import { devicesApi, type DeviceRow, type DeviceSyncResult } from './devices.api';

vi.mock('./devices.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./devices.api')>()),
  devicesApi: { all: vi.fn(), sync: vi.fn() },
}));

const realtime = vi.hoisted(() => {
  const handlers = new Map<string, Set<(payload?: unknown) => void>>();
  const subscribe = (event: string, handler: (payload?: unknown) => void) => {
    const set = handlers.get(event) ?? new Set();
    set.add(handler);
    handlers.set(event, set);
    return () => set.delete(handler);
  };
  const emit = (event: string, payload?: unknown) => handlers.get(event)?.forEach((handler) => handler(payload));
  return { handlers, subscribe, emit };
});

vi.mock('@/providers/RealtimeProvider', () => ({
  useRealtime: () => ({ connected: true, subscribe: realtime.subscribe }),
}));

vi.mock('@/features/streaming/components/LiveStreamDialog', () => ({
  LiveStreamDialog: ({ device, onClose, locationPanel }: {
    device: { deviceCode: string };
    onClose: () => void;
    locationPanel?: ReactNode;
  }) => (
    <div role="dialog">
      live {device.deviceCode}
      {locationPanel}
      <button type="button" onClick={onClose}>ปิดจอ</button>
    </div>
  ),
}));

vi.mock('@/features/work-orders/WorkOrderLiveCameraLocation', () => ({
  WorkOrderLiveCameraLocation: ({ deviceId }: { deviceId: string | null }) => <p>location of {deviceId}</p>,
}));

type Seed = Partial<Omit<DeviceRow, 'id' | 'deviceCode'>> & { id: string; deviceCode: string };

const device = (over: Seed): DeviceRow => ({
  name: null,
  vendorDeviceId: over.deviceCode,
  model: 'DH-MPT230',
  serialNo: null,
  status: 1,
  platformState: 'online',
  platformStatusFetchedAt: new Date().toISOString(),
  vendorSeenAt: '2026-12-10T07:00:00.000Z',
  vendorMissingSince: null,
  lastFixAt: null,
  ...over,
}) as DeviceRow;

const rows = [
  device({ id: '1', deviceCode: 'BC-001', name: 'ทีมช่าง A' }),
  device({ id: '2', deviceCode: 'BC-002', platformState: 'offline' }),
  device({ id: '3', deviceCode: 'BC-003', platformState: 'unknown', vendorMissingSince: '2026-12-09T00:00:00.000Z' }),
];

const result: DeviceSyncResult = {
  vendorTotal: 4, complete: true, created: 1, updated: 0, missing: 1, reappeared: 0, skipped: 1,
  createdCodes: ['BC-004'], missingCodes: ['BC-003'], reappearedCodes: [],
  skippedItems: [{ vendorDeviceId: 'NVR-01', reason: 'unsupportedType' }],
};

const noChange: DeviceSyncResult = {
  ...result, created: 0, missing: 0, skipped: 0, createdCodes: [], missingCodes: [], skippedItems: [],
};

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.search}</output>;
}

const renderPage = (url = '/devices', { strict = false } = {}) => {
  const page = (
    <MemoryRouter initialEntries={[url]}>
      <DevicesPage />
      <LocationProbe />
      <Link to="/devices?q=BC-002">ค้นหา BC-002</Link>
    </MemoryRouter>
  );
  return renderWithProviders(strict ? <StrictMode>{page}</StrictMode> : page);
};

const afterAutoSync = async () => {
  await waitFor(() => expect(devicesApi.sync).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Sync รายการกล้อง' })).not.toHaveAttribute('aria-disabled'));
};

const tableRows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);

describe('DevicesPage', () => {
  beforeEach(() => {
    vi.mocked(devicesApi.all).mockResolvedValue(rows);
    vi.mocked(devicesApi.sync).mockResolvedValue(noChange);
  });

  afterEach(() => {
    toast.dismiss();
    signOut();
    realtime.handlers.clear();
    vi.clearAllMocks();
  });

  it('lists every camera with counts on the status tabs', async () => {
    signIn(['devices:read']);
    renderPage();

    expect(await screen.findByRole('heading', { level: 1, name: 'กล้องในระบบ' })).toBeInTheDocument();
    expect(screen.getByText('รายชื่อกล้องในระบบ และสถานะว่าพร้อมใช้งานหรือไม่')).toHaveClass('text-control');
    expect(screen.queryByText(/อัตโนมัติทุก 1 ชม\./)).not.toBeInTheDocument();
    expect(await screen.findByText('BC-001')).toBeInTheDocument();
    expect(screen.getByText('ทีมช่าง A')).toBeInTheDocument();
    expect(tableRows()).toHaveLength(3);
    expect(screen.getByText('แสดง 3 จาก 3 ตัว')).toBeInTheDocument();
    expect(screen.queryByText(/อัปเดต/)).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /ทั้งหมด/ })).toHaveTextContent('3');
    expect(screen.getByRole('tab', { name: /ออนไลน์/ })).toHaveTextContent('1');
    expect(screen.getByRole('tab', { name: /หายจาก DSS/ })).toHaveTextContent('1');
    expect(screen.queryByText(/หายจาก DSS ตั้งแต่/)).not.toBeInTheDocument();
  });

  it('filters by tab and by search and keeps both in the URL', async () => {
    signIn(['devices:read']);
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('BC-001');

    await user.click(screen.getByRole('tab', { name: /ออฟไลน์/ }));
    expect(tableRows()).toHaveLength(1);
    expect(screen.getByText('BC-002')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('?status=offline');

    await user.click(screen.getByRole('tab', { name: /ทั้งหมด/ }));
    expect(screen.getByTestId('location')).toBeEmptyDOMElement();
    await user.type(screen.getByRole('searchbox', { name: 'ค้นหากล้อง' }), 'ช่าง a');
    expect(tableRows()).toHaveLength(1);
    expect(screen.getByText('BC-001')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('?q=%E0%B8%8A'));
  });

  it('opens on the tab and search named in the URL', async () => {
    signIn(['devices:read']);
    renderPage('/devices?status=unknown&q=bc');
    await screen.findByText('BC-003');

    expect(screen.getByRole('tab', { name: /ไม่ทราบสถานะ/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('searchbox', { name: 'ค้นหากล้อง' })).toHaveValue('bc');
    expect(tableRows()).toHaveLength(1);
  });

  it('says a status tab is empty and offers to clear a search with no match', async () => {
    signIn(['devices:read']);
    vi.mocked(devicesApi.all).mockResolvedValue([rows[0]!]);
    const user = userEvent.setup();
    renderPage('/devices?status=offline');

    expect(await screen.findByText('ไม่มีกล้องออฟไลน์ตอนนี้')).toBeInTheDocument();
    expect(screen.getByText('รายการอัปเดตเองเมื่อสถานะกล้องเปลี่ยน')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /ทั้งหมด/ }));
    await user.type(screen.getByRole('searchbox', { name: 'ค้นหากล้อง' }), 'zzz');
    expect(screen.getByText('ไม่พบกล้องที่ตรงกับ “zzz”')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ล้างคำค้นหา' }));
    expect(screen.getByRole('searchbox', { name: 'ค้นหากล้อง' })).toHaveValue('');
    expect(tableRows()).toHaveLength(1);
  });

  it('shows code and name in their own columns, then status', async () => {
    signIn(['devices:read']);
    renderPage();
    await screen.findByText('BC-001');

    const headers = within(screen.getByRole('table')).getAllByRole('columnheader').map((cell) => cell.textContent);
    expect(headers).toEqual(['รหัส', 'ชื่อ', 'สถานะ', 'GPS ล่าสุด', 'รุ่น · Serial']);
    const cells = within(tableRows()[0]!).getAllByRole('cell');
    expect(cells[0]).toHaveTextContent('BC-001');
    expect(cells[0]).not.toHaveTextContent('ทีมช่าง A');
    expect(cells[1]).toHaveTextContent('ทีมช่าง A');
  });

  it('notes a stale status and the stored fallback, and stays quiet when fresh', async () => {
    signIn(['devices:read']);
    vi.mocked(devicesApi.all).mockResolvedValue([
      rows[0]!,
      device({ id: '4', deviceCode: 'BC-004', platformStatusFetchedAt: new Date(Date.now() - 10 * 60_000).toISOString() }),
      device({ id: '5', deviceCode: 'BC-005', platformStatusFetchedAt: null }),
    ]);
    renderPage();
    await screen.findByText('BC-001');

    const [fresh, stale, fallback] = tableRows();
    expect(fresh).not.toHaveTextContent('สถานะเมื่อ');
    expect(stale).toHaveTextContent('สถานะเมื่อ 10 นาทีที่แล้ว');
    expect(fallback).toHaveTextContent('DSS ไม่ตอบ แสดงสถานะล่าสุดในระบบ');
  });

  it('shows how old the statuses are and says so while refreshing keeps failing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      signIn(['devices:read']);
      renderPage();
      await screen.findByText('BC-001');
      expect(screen.queryByText('อัปเดตสถานะกล้องไม่สำเร็จ แสดงข้อมูลล่าสุดที่มี')).not.toBeInTheDocument();
      vi.mocked(devicesApi.all).mockRejectedValue(apiError(503, { code: 'SERVICE_UNAVAILABLE', message: 'ระบบยังไม่พร้อม' }));

      await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));

      expect(tableRows()[0]).toHaveTextContent('สถานะเมื่อ 5 นาทีที่แล้ว');
      expect(screen.getByText('อัปเดตสถานะกล้องไม่สำเร็จ แสดงข้อมูลล่าสุดที่มี')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('hides sync without org:manage', async () => {
    signIn(['devices:read']);
    renderPage();
    await screen.findByText('BC-001');

    expect(screen.queryByRole('button', { name: 'Sync รายการกล้อง' })).not.toBeInTheDocument();
  });

  it('syncs once on open for org:manage and stays quiet when nothing changed', async () => {
    signIn(['devices:read', 'org:manage']);
    renderPage('/devices', { strict: true });
    await screen.findByText('BC-001');

    await afterAutoSync();
    await waitFor(() => expect(devicesApi.all).toHaveBeenCalledTimes(2));
    expect(devicesApi.sync).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('ข้อมูลตรงกับ DSS แล้ว ไม่มีกล้องเปลี่ยนแปลง')).not.toBeInTheDocument();
    expect(screen.queryByText(/^Sync เสร็จ/)).not.toBeInTheDocument();
  });

  it('does not sync on open without org:manage', async () => {
    signIn(['devices:read']);
    renderPage();
    await screen.findByText('BC-001');

    await waitFor(() => expect(devicesApi.all).toHaveBeenCalledTimes(1));
    expect(devicesApi.sync).not.toHaveBeenCalled();
  });

  it('toasts an automatic sync that found changes', async () => {
    signIn(['devices:read', 'org:manage']);
    vi.mocked(devicesApi.sync).mockResolvedValue({ ...noChange, missing: 1, missingCodes: ['BC-003'] });
    renderPage();

    const title = (await screen.findAllByText('Sync เสร็จ · DSS ส่งมา 4 ตัว'))[0]!;
    expect(title.closest('[data-tone]')).toHaveAttribute('data-tone', 'warning');
    expect(screen.getAllByText('หายจาก DSS 1').length).toBeGreaterThan(0);
  });

  it('stays quiet when the automatic sync finds another sync running', async () => {
    signIn(['devices:read', 'org:manage']);
    vi.mocked(devicesApi.sync).mockRejectedValue(
      apiError(409, { code: 'DEVICE_SYNC_BUSY', message: 'ระบบกำลัง sync กล้องอยู่ ลองอีกครั้งในอีกสักครู่' }),
    );
    renderPage();
    await screen.findByText('BC-001');

    await afterAutoSync();
    expect(screen.queryByText('มีรอบ sync ที่กำลังทำงานอยู่')).not.toBeInTheDocument();
    expect(screen.queryByText('ระบบกำลัง sync กล้องอยู่ ลองอีกครั้งในอีกสักครู่')).not.toBeInTheDocument();
  });

  it('toasts an automatic sync that failed', async () => {
    signIn(['devices:read', 'org:manage']);
    vi.mocked(devicesApi.sync).mockRejectedValue(
      apiError(502, { code: 'DEVICE_SYNC_FAILED', message: 'ดึงรายการกล้องจาก DSS ไม่สำเร็จ ลองอีกครั้ง' }),
    );
    renderPage();

    expect((await screen.findAllByText('Sync รายการกล้องไม่สำเร็จ'))[0]).toBeInTheDocument();
    expect(screen.getAllByText('ดึงรายการกล้องจาก DSS ไม่สำเร็จ ลองอีกครั้ง').length).toBeGreaterThan(0);
  });

  it('shows the DSS column only with org:manage', async () => {
    signIn(['devices:read']);
    const { unmount } = renderPage();
    await screen.findByText('BC-001');
    expect(screen.queryByRole('columnheader', { name: 'ใน DSS' })).not.toBeInTheDocument();
    unmount();

    signIn(['devices:read', 'org:manage']);
    renderPage();
    await screen.findByText('BC-001');
    const headers = within(screen.getByRole('table')).getAllByRole('columnheader').map((cell) => cell.textContent);
    expect(headers.indexOf('ใน DSS')).toBe(headers.indexOf('สถานะ') + 1);
    const cellsOf = (code: string) => within(tableRows().find((row) => row.textContent?.includes(code))!).getAllByRole('cell');
    const dssColumn = headers.indexOf('ใน DSS');
    expect(cellsOf('BC-001')[dssColumn]).toHaveTextContent(/^พบ$/);
    expect(cellsOf('BC-003')[dssColumn]).toHaveTextContent(/^ไม่พบตั้งแต่ /);
    expect(within(cellsOf('BC-003')[dssColumn]!).getByText('ไม่พบ')).toHaveClass('text-warning-foreground');
    expect(cellsOf('BC-003')[headers.indexOf('สถานะ')]).not.toHaveTextContent(/DSS/);
  });

  it('syncs with DSS, shows the result in a toast and reloads the list', async () => {
    signIn(['devices:read', 'org:manage']);
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('BC-001');
    await afterAutoSync();
    await waitFor(() => expect(devicesApi.all).toHaveBeenCalledTimes(2));
    let finish: (value: DeviceSyncResult) => void = () => undefined;
    vi.mocked(devicesApi.sync).mockReturnValue(new Promise((resolve) => { finish = resolve; }));

    await user.click(screen.getByRole('button', { name: 'Sync รายการกล้อง' }));
    const running = screen.getByRole('button', { name: 'กำลัง sync…' });
    expect(running).toHaveAttribute('aria-disabled', 'true');
    expect(running).toHaveFocus();
    await user.click(running);
    expect(devicesApi.sync).toHaveBeenCalledTimes(2);

    finish({ ...result, missing: 0, missingCodes: [] });
    expect((await screen.findAllByText('Sync เสร็จ · DSS ส่งมา 4 ตัว'))[0]).toBeInTheDocument();
    expect(screen.getAllByText('เพิ่มใหม่ 1 · ข้าม 1').length).toBeGreaterThan(0);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() => expect(devicesApi.all).toHaveBeenCalledTimes(3));
  });

  it('says when nothing changed', async () => {
    signIn(['devices:read', 'org:manage']);
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('BC-001');
    await afterAutoSync();

    await user.click(screen.getByRole('button', { name: 'Sync รายการกล้อง' }));

    expect((await screen.findAllByText('ข้อมูลตรงกับ DSS แล้ว ไม่มีกล้องเปลี่ยนแปลง'))[0]).toBeInTheDocument();
    expect(devicesApi.sync).toHaveBeenCalledTimes(2);
  });

  it('warns in the toast when cameras went missing or DSS sent a partial list', async () => {
    signIn(['devices:read', 'org:manage']);
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('BC-001');
    await afterAutoSync();
    vi.mocked(devicesApi.sync).mockResolvedValue({ ...result, complete: false });

    await user.click(screen.getByRole('button', { name: 'Sync รายการกล้อง' }));

    const title = (await screen.findAllByText('Sync เสร็จ · DSS ส่งมา 4 ตัว'))[0]!;
    expect(title.closest('[data-tone]')).toHaveAttribute('data-tone', 'warning');
    expect(
      screen.getAllByText('เพิ่มใหม่ 1 · หายจาก DSS 1 · ข้าม 1 · DSS ส่งรายการไม่ครบ รอบนี้ระบบจึงยังไม่ระบุกล้องที่หายจาก DSS').length,
    ).toBeGreaterThan(0);
  });

  it('shows a running sync as a warning toast, not a failure', async () => {
    signIn(['devices:read', 'org:manage']);
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('BC-001');
    await afterAutoSync();
    vi.mocked(devicesApi.sync).mockRejectedValue(
      apiError(409, { code: 'DEVICE_SYNC_BUSY', message: 'ระบบกำลัง sync กล้องอยู่ ลองอีกครั้งในอีกสักครู่' }),
    );

    await user.click(screen.getByRole('button', { name: 'Sync รายการกล้อง' }));

    const title = (await screen.findAllByText('มีรอบ sync ที่กำลังทำงานอยู่'))[0]!;
    expect(title.closest('[data-tone]')).toHaveAttribute('data-tone', 'warning');
    expect(screen.getAllByText('ระบบกำลัง sync กล้องอยู่ ลองอีกครั้งในอีกสักครู่').length).toBeGreaterThan(0);
    expect(screen.queryByText('Sync รายการกล้องไม่สำเร็จ')).not.toBeInTheDocument();
  });

  it('shows the server message in an error toast when sync fails and lets the user try again', async () => {
    signIn(['devices:read', 'org:manage']);
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('BC-001');
    await afterAutoSync();
    vi.mocked(devicesApi.sync).mockRejectedValue(
      apiError(502, { code: 'DEVICE_SYNC_FAILED', message: 'ดึงรายการกล้องจาก DSS ไม่สำเร็จ ลองอีกครั้ง' }),
    );

    await user.click(screen.getByRole('button', { name: 'Sync รายการกล้อง' }));

    expect((await screen.findAllByText('Sync รายการกล้องไม่สำเร็จ'))[0]).toBeInTheDocument();
    expect(screen.getAllByText('ดึงรายการกล้องจาก DSS ไม่สำเร็จ ลองอีกครั้ง').length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sync รายการกล้อง' })).not.toHaveAttribute('aria-disabled'));
  });

  it('opens live only for a watchable camera and says why the others cannot', async () => {
    signIn(['devices:read', 'streaming:view-live']);
    vi.mocked(devicesApi.all).mockResolvedValue([...rows, device({ id: '6', deviceCode: 'BC-006', status: 4 })]);
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('BC-001');

    const offline = screen.getByRole('button', { name: 'กล้อง BC-002 ออฟไลน์ ดูสดได้เมื่อกล้องออนไลน์' });
    expect(offline).toHaveAttribute('aria-disabled', 'true');
    expect(offline).toHaveAttribute('data-tooltip', 'กล้อง BC-002 ออฟไลน์ ดูสดได้เมื่อกล้องออนไลน์');
    expect(screen.getByRole('button', { name: 'ยังไม่ทราบสถานะกล้อง BC-003 ดูสดได้เมื่อกล้องออนไลน์' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'กล้อง BC-006 ปลดระวางแล้ว ดูสดไม่ได้' })).toBeInTheDocument();

    await user.click(offline);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const watch = screen.getByRole('button', { name: 'ดูสดกล้อง BC-001' });
    await user.click(watch);
    expect(screen.getByRole('dialog')).toHaveTextContent('live BC-001');
    expect(screen.getByRole('dialog')).toHaveTextContent('location of 1');

    await user.click(screen.getByRole('button', { name: 'ปิดจอ' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(watch).toHaveFocus());
  });

  it('has no live column without streaming:view-live', async () => {
    signIn(['devices:read']);
    renderPage();
    await screen.findByText('BC-001');

    expect(screen.queryByRole('button', { name: 'ดูสดกล้อง BC-001' })).not.toBeInTheDocument();
  });

  it('shows the empty state with the sync hint', async () => {
    signIn(['devices:read', 'org:manage']);
    vi.mocked(devicesApi.all).mockResolvedValue([]);
    renderPage();

    expect(await screen.findByText('ยังไม่มีกล้องในระบบ')).toBeInTheDocument();
    expect(screen.getByText('กด Sync รายการกล้อง เพื่อดึงข้อมูลจาก DSS')).toBeInTheDocument();
  });

  it('says the list failed to load and loads it again on retry', async () => {
    signIn(['devices:read']);
    vi.mocked(devicesApi.all).mockRejectedValueOnce(apiError(500, { code: 'INTERNAL_ERROR', message: 'เกิดข้อผิดพลาด' }));
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText('โหลดรายการกล้องไม่สำเร็จ')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ลองใหม่' }));

    expect(await screen.findByText('BC-001')).toBeInTheDocument();
    expect(devicesApi.all).toHaveBeenCalledTimes(2);
  });

  it('reloads the list once for a burst of camera-status hints', async () => {
    signIn(['devices:read']);
    renderPage();
    await screen.findByText('BC-001');
    expect(devicesApi.all).toHaveBeenCalledTimes(1);

    realtime.emit('tracking:camera-status-changed');
    realtime.emit('workorder:camera-status-changed');

    await waitFor(() => expect(devicesApi.all).toHaveBeenCalledTimes(2), { timeout: 2000 });
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(devicesApi.all).toHaveBeenCalledTimes(2);
  });

  it('shows the first GPS fix after a live GPS batch without a camera-status change', async () => {
    signIn(['devices:read', 'tracking:view']);
    renderPage();
    await screen.findByText('BC-001');
    expect(within(tableRows()[0]!).getByText('ยังไม่มีพิกัด')).toBeInTheDocument();

    const recordedAt = new Date(Date.now() - 5 * 60_000).toISOString();
    vi.mocked(devicesApi.all).mockResolvedValue([
      { ...rows[0]!, lastFixAt: recordedAt }, ...rows.slice(1),
    ]);
    realtime.emit('gps:batch', {
      points: [{ deviceId: '1', lat: 13.71921, lng: 100.52105, speedKph: null, heading: null, recordedAt, isValidFix: true }],
    });

    await waitFor(() => {
      expect(within(tableRows()[0]!).getByText('5 นาทีที่แล้ว')).toBeInTheDocument();
    }, { timeout: 2000 });
    expect(within(tableRows()[0]!).queryByText('ยังไม่มีพิกัด')).not.toBeInTheDocument();
    expect(within(tableRows()[1]!).getByText('ยังไม่มีพิกัด')).toBeInTheDocument();
  });

  it('does not reload the camera list for an empty live GPS batch', async () => {
    signIn(['devices:read', 'tracking:view']);
    renderPage();
    await screen.findByText('BC-001');
    expect(devicesApi.all).toHaveBeenCalledTimes(1);

    vi.useFakeTimers();
    try {
      await act(async () => {
        realtime.emit('gps:batch', { points: [] });
        await vi.advanceTimersByTimeAsync(1000);
      });

      expect(devicesApi.all).toHaveBeenCalledTimes(1);
      expect(tableRows()).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves focus alone when the watched camera left the list before the dialog closed', async () => {
    signIn(['devices:read', 'streaming:view-live']);
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('BC-001');

    await user.click(screen.getByRole('button', { name: 'ดูสดกล้อง BC-001' }));
    vi.mocked(devicesApi.all).mockResolvedValue(rows.slice(1));
    realtime.emit('tracking:camera-status-changed');
    await waitFor(() => expect(tableRows()).toHaveLength(2), { timeout: 2000 });

    await user.click(screen.getByRole('button', { name: 'ปิดจอ' }));
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'ดูสดกล้อง BC-001' })).not.toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });

  it('follows a search that changes in the URL', async () => {
    signIn(['devices:read']);
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('BC-001');

    await user.click(screen.getByRole('link', { name: 'ค้นหา BC-002' }));

    expect(screen.getByRole('searchbox', { name: 'ค้นหากล้อง' })).toHaveValue('BC-002');
    expect(tableRows()).toHaveLength(1);
  });

  it('drops the search from the URL once the box is emptied', async () => {
    signIn(['devices:read']);
    const user = userEvent.setup();
    renderPage('/devices?q=bc-00');
    await screen.findByText('BC-001');

    await user.clear(screen.getByRole('searchbox', { name: 'ค้นหากล้อง' }));

    await waitFor(() => expect(screen.getByTestId('location')).toBeEmptyDOMElement());
    expect(tableRows()).toHaveLength(3);
  });

  it('splits more than 50 cameras into pages', async () => {
    signIn(['devices:read']);
    vi.mocked(devicesApi.all).mockResolvedValue(
      Array.from({ length: 51 }, (_, index) =>
        device({ id: String(index + 1), deviceCode: `BC-${String(index + 1).padStart(3, '0')}` })),
    );
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('BC-001');
    expect(tableRows()).toHaveLength(50);
    const toFirstRow = watchTableScroll(screen.getByRole('table'));

    await user.click(screen.getByRole('button', { name: 'ไปหน้าถัดไปของรายการกล้องในระบบ' }));

    expect(toFirstRow).toHaveBeenCalledExactlyOnceWith({ top: 0 });

    expect(tableRows()).toHaveLength(1);
    expect(screen.getByText('BC-051')).toBeInTheDocument();
  });

  it('shows the DSS code, the last fix and whichever of model and serial exist', async () => {
    signIn(['devices:read']);
    vi.mocked(devicesApi.all).mockResolvedValue([
      device({
        id: '1',
        deviceCode: 'BC-001',
        vendorDeviceId: 'DSS-9001',
        lastFixAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        model: null,
        serialNo: 'SN-1',
      }),
      device({ id: '2', deviceCode: 'BC-002', model: null, serialNo: null }),
      device({ id: '3', deviceCode: 'BC-003', serialNo: 'SN-3' }),
    ]);
    renderPage();
    await screen.findByText('BC-001');

    const [withFix, bare, both] = tableRows().map((row) => within(row).getAllByRole('cell'));
    expect(withFix![0]).toHaveTextContent('รหัส DSS DSS-9001');
    expect(withFix![3]).toHaveTextContent('5 นาทีที่แล้ว');
    expect(withFix![4]).toHaveTextContent('SN-1');
    expect(withFix![4]).not.toHaveTextContent('DH-MPT230');
    expect(bare![0]).not.toHaveTextContent('รหัส DSS');
    expect(bare![3]).toHaveTextContent('ยังไม่มีพิกัด');
    expect(bare![4]).toHaveTextContent('—');
    expect(both![4]).toHaveTextContent('DH-MPT230');
    expect(both![4]).toHaveTextContent('SN-3');
  });
});
