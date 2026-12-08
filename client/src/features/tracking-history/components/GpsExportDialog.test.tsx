import { useQuery } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { cameraSchema } from '@/lib/deviceIdentity';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { triggerBrowserDownload } from '@/features/evidence/evidenceDownload';
import { formatDayMonthYear } from '@/lib/time';
import { deferred } from '@/test/deferred';
import { apiError, renderWithProviders } from '@/test/renderPage';
import { historyApi } from '../history.api';
import { gpsExportsApi, type GpsExportView } from '../gpsExports.api';
import { bangkokToday } from '../gpsExportRange';
import { shiftDay } from '../historyRange';
import { GpsExportDialog } from './GpsExportDialog';

vi.mock('../history.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../history.api')>();
  return { ...actual, historyApi: { devices: vi.fn(), history: vi.fn() } };
});
vi.mock('../gpsExports.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../gpsExports.api')>();
  return { ...actual, gpsExportsApi: { request: vi.fn(), list: vi.fn(), ticket: vi.fn() } };
});
vi.mock('@/features/evidence/evidenceDownload', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/evidence/evidenceDownload')>();
  return { ...actual, triggerBrowserDownload: vi.fn() };
});

const exportsApi = vi.mocked(gpsExportsApi);
const today = bangkokToday();
const d1 = shiftDay(today, -1);
const d2 = shiftDay(today, -2);
const cameras = Array.from({ length: 31 }, (_, i) => cameraSchema.parse({
  id: String(i + 1),
  deviceCode: `SIM-${String(i + 1).padStart(4, '0')}`,
  name: i === 0 ? 'กล้องจำลอง 1' : null,
}));
const view = (extra: Partial<GpsExportView> = {}): GpsExportView => ({
  id: '9',
  status: 1,
  progress: 0,
  fromDate: today,
  toDate: today,
  deviceCount: 1,
  rowCount: null,
  fileName: null,
  fileSizeBytes: null,
  requestedAt: '2026-12-03T03:00:00.000Z',
  expiresAt: null,
  errorMessage: null,
  ...extra,
});
const paged = (rows: GpsExportView[]) => ({ data: rows, page: 1, pageSize: 20, total: rows.length });

function Harness({ deviceId = '1', fromDate = null, toDate = null }: {
  deviceId?: string | null;
  fromDate?: string | null;
  toDate?: string | null;
}) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>เปิด</button>
      <GpsExportDialog open={open} onOpenChange={setOpen}
        initialDeviceId={deviceId} initialFromDate={fromDate} initialToDate={toDate} />
    </>
  );
}

function LoadedPageHarness() {
  const devices = useQuery({ queryKey: ['tracking', 'history-devices'], queryFn: historyApi.devices });
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" disabled={!devices.data} onClick={() => setOpen(true)}>เปิด</button>
      <GpsExportDialog open={open} onOpenChange={setOpen} initialDeviceId="1" initialFromDate={null} initialToDate={null} />
    </>
  );
}

const createButton = () => screen.getByRole('button', { name: 'สร้างไฟล์' });

describe('GpsExportDialog', () => {
  beforeEach(() => {
    vi.mocked(historyApi.devices).mockResolvedValue(cameras);
    exportsApi.list.mockResolvedValue(paged([]));
    exportsApi.request.mockResolvedValue(view());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  it('opens with the page camera as a chip and the loaded days', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness fromDate={d2} toDate={d1} />);
    const chips = screen.getByRole('list', { name: 'กล้องที่เลือก' });
    expect(await within(chips).findByText('SIM-0001')).toBeInTheDocument();
    expect(screen.getByText('1 / 30')).toBeInTheDocument();
    expect(screen.getByText('ย้อนหลังได้ไม่เกิน 3 เดือน')).toBeInTheDocument();
    expect(screen.getByText('ไฟล์ใหญ่อาจใช้เวลาหลายนาที ปิดหน้าต่างได้ ไฟล์จะอยู่ในรายการด้านล่าง 24 ชั่วโมง')).toBeInTheDocument();

    await user.click(createButton());
    await waitFor(() => expect(exportsApi.request).toHaveBeenCalledWith({ deviceIds: ['1'], fromDate: d2, toDate: d1 }));
  });

  it('opening with the cameras already loaded keeps the camera list closed and focuses the title', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LoadedPageHarness />);
    const opener = screen.getByRole('button', { name: 'เปิด' });
    await waitFor(() => expect(opener).toBeEnabled());
    await user.click(opener);

    const dialog = await screen.findByRole('dialog', { name: 'Export ประวัติเส้นทาง (Excel)' });
    const picker = within(dialog).getByRole('combobox', { name: 'กล้อง' });
    expect(picker).toBeEnabled();
    expect(picker).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(within(dialog).getByRole('heading', { name: 'Export ประวัติเส้นทาง (Excel)' })).toHaveFocus();
  });

  it('the first Escape closes only the camera list and the second closes the dialog', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness />);
    const picker = screen.getByRole('combobox', { name: 'กล้อง' });
    await waitFor(() => expect(picker).toBeEnabled());
    await user.click(picker);
    expect(picker).toHaveAttribute('aria-expanded', 'true');

    await user.keyboard('{Escape}');
    expect(picker).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('without a page camera or range it starts empty with today', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness deviceId={null} />);
    expect(screen.queryByRole('list', { name: 'กล้องที่เลือก' })).toBeNull();
    expect(screen.getByText('0 / 30')).toBeInTheDocument();
    expect(createButton()).toBeDisabled();

    const picker = screen.getByRole('combobox', { name: 'กล้อง' });
    await waitFor(() => expect(picker).toBeEnabled());
    await user.click(picker);
    await user.click(await screen.findByRole('option', { name: /SIM-0002/ }));
    await user.click(picker);
    expect(screen.queryByRole('option', { name: /SIM-0002/ })).toBeNull();
    await user.keyboard('{Escape}');
    expect(picker).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.click(createButton());
    await waitFor(() => expect(exportsApi.request).toHaveBeenCalledWith({ deviceIds: ['2'], fromDate: today, toDate: today }));
  });

  it('limits the selection to 30 cameras', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness />);
    const picker = screen.getByRole('combobox', { name: 'กล้อง' });
    await waitFor(() => expect(picker).toBeEnabled());
    await user.click(picker);
    await user.keyboard('{ArrowDown}{Enter}'.repeat(29));

    expect(within(screen.getByRole('list', { name: 'กล้องที่เลือก' })).getAllByRole('listitem')).toHaveLength(30);
    expect(screen.getByText('30 / 30')).toBeInTheDocument();
    expect(picker).toBeDisabled();
    expect(screen.getByText('เลือกได้สูงสุด 30 กล้อง')).toBeInTheDocument();
    expect(picker).toHaveAccessibleDescription('เลือกได้สูงสุด 30 กล้อง');
    expect(createButton()).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'นำ SIM-0002 ออก' }));
    expect(screen.getByText('29 / 30')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'นำ SIM-0003 ออก' })).toHaveFocus();
    expect(picker).toBeEnabled();
    expect(screen.queryByText('เลือกได้สูงสุด 30 กล้อง')).toBeNull();
  });

  it('removes a camera chip and cannot create without cameras', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness />);
    await user.click(await screen.findByRole('button', { name: 'นำ SIM-0001 ออก' }));
    expect(screen.queryByRole('list', { name: 'กล้องที่เลือก' })).toBeNull();
    expect(screen.getByText('0 / 30')).toBeInTheDocument();
    expect(createButton()).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'กล้อง' })).toHaveFocus();

    const form = createButton().closest('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form!);
    expect(exportsApi.request).not.toHaveBeenCalled();
  });

  it('allows Escape to close the dialog when focus falls outside the picker', async () => {
    renderWithProviders(<Harness />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('creates the file and lists it as queued', async () => {
    const user = userEvent.setup();
    exportsApi.list.mockResolvedValueOnce(paged([])).mockResolvedValue(paged([view({ status: 1 })]));
    renderWithProviders(<Harness />);
    const files = screen.getByRole('region', { name: 'ไฟล์ของฉัน (24 ชม.)' });
    expect(await within(files).findByText('ยังไม่มีไฟล์')).toBeInTheDocument();

    await user.click(createButton());
    await waitFor(() => expect(exportsApi.request).toHaveBeenCalledWith({ deviceIds: ['1'], fromDate: today, toDate: today }));
    expect(await within(files).findByText('รอคิว')).toBeInTheDocument();
    expect(within(files).queryByText('ยังไม่มีไฟล์')).toBeNull();
    expect(createButton()).toBeDisabled();
  });

  it('blocks a new file while mine is being created and allows it once that file is ready', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const hint = 'มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน';
    exportsApi.list.mockResolvedValue(paged([view({ status: 2, progress: 40 })]));
    renderWithProviders(<Harness />);
    const files = screen.getByRole('region', { name: 'ไฟล์ของฉัน (24 ชม.)' });
    expect(await within(files).findByText('กำลังสร้าง 40%')).toBeInTheDocument();
    expect(createButton()).toBeDisabled();
    expect(screen.getByText(hint)).toBeInTheDocument();
    expect(createButton()).toHaveAccessibleDescription(hint);

    exportsApi.list.mockResolvedValue(paged([view({ status: 3, progress: 100, fileName: 'gps-history_20261203-20261203.xlsx', fileSizeBytes: '2048' })]));
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(await within(files).findByText('พร้อมดาวน์โหลด')).toBeInTheDocument();
    expect(createButton()).toBeEnabled();
    expect(screen.queryByText(hint)).toBeNull();
    expect(exportsApi.request).not.toHaveBeenCalled();
  });

  it('reopening the dialog shows the running export', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const user = userEvent.setup();
    exportsApi.list.mockResolvedValue(paged([view({ status: 2, progress: 40, deviceCount: 3 })]));
    renderWithProviders(<Harness />);
    expect(await screen.findByText('กำลังสร้าง 40%')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'ปิด' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(screen.getByRole('button', { name: 'เปิด' }));
    const files = await screen.findByRole('region', { name: 'ไฟล์ของฉัน (24 ชม.)' });
    expect(within(files).getByText('กำลังสร้าง 40%')).toBeInTheDocument();
    expect(within(files).getByText(/3 กล้อง/)).toBeInTheDocument();
    expect(within(files).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    await waitFor(() => expect(exportsApi.list).toHaveBeenCalledTimes(2));

    exportsApi.list.mockResolvedValue(paged([view({ status: 3, progress: 100, fileName: 'gps-history_20261203-20261203.xlsx', fileSizeBytes: '2048' })]));
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(exportsApi.list).toHaveBeenCalledTimes(3);
    expect(await within(files).findByText('พร้อมดาวน์โหลด')).toBeInTheDocument();
    expect(within(files).getByText('2 KB')).toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(6000));
    expect(exportsApi.list).toHaveBeenCalledTimes(3);
  });

  it('downloads a ready file and shows failed and expired rows', async () => {
    const user = userEvent.setup();
    exportsApi.list.mockResolvedValue(paged([
      view({ id: '9', status: 3, progress: 100, fileName: 'gps-history_20261201-20261203.xlsx', fileSizeBytes: '2048' }),
      view({ id: '8', status: 4, errorMessage: 'พื้นที่เก็บไฟล์ไม่พอ ลองใหม่ภายหลัง' }),
      view({ id: '7', status: 5 }),
    ]));
    exportsApi.ticket.mockResolvedValue({
      url: '/api/tracking/exports/download?ticket=abc',
      fileName: 'gps-history_20261201-20261203.xlsx',
    });
    renderWithProviders(<Harness />);
    const files = screen.getByRole('region', { name: 'ไฟล์ของฉัน (24 ชม.)' });
    expect(await within(files).findByText('พร้อมดาวน์โหลด')).toBeInTheDocument();
    expect(within(files).getByText('ไม่สำเร็จ')).toBeInTheDocument();
    expect(within(files).getByText('พื้นที่เก็บไฟล์ไม่พอ ลองใหม่ภายหลัง')).toBeInTheDocument();
    expect(within(files).getByText('หมดอายุ')).toBeInTheDocument();
    expect(within(files).getAllByRole('button', { name: 'ดาวน์โหลด' })).toHaveLength(1);

    await user.click(within(files).getByRole('button', { name: 'ดาวน์โหลด' }));
    await waitFor(() => expect(triggerBrowserDownload).toHaveBeenCalledWith(
      '/api/tracking/exports/download?ticket=abc',
      'gps-history_20261201-20261203.xlsx',
    ));
    expect(exportsApi.ticket).toHaveBeenCalledWith('9');
  });

  it('labels multi-day files and disables only the download with a pending ticket', async () => {
    const user = userEvent.setup();
    const ticket = deferred<{ url: string; fileName: string }>();
    exportsApi.list.mockResolvedValue(paged([
      view({ id: '9', status: 3, fromDate: d2, toDate: d1 }),
      view({ id: '8', status: 3 }),
    ]));
    exportsApi.ticket.mockReturnValue(ticket.promise);
    renderWithProviders(<Harness />);
    const files = screen.getByRole('region', { name: 'ไฟล์ของฉัน (24 ชม.)' });
    const range = `${formatDayMonthYear(d2, 'th')} – ${formatDayMonthYear(d1, 'th')}`;
    const file = (await within(files).findByText(range)).closest('li');
    expect(file).not.toBeNull();
    const download = within(file!).getByRole('button', { name: 'ดาวน์โหลด' });

    await user.click(download);

    await waitFor(() => expect(download).toBeDisabled());
    expect(within(files).getAllByRole('button', { name: 'ดาวน์โหลด' }).filter((button) => button !== download)[0]).toBeEnabled();
    await act(async () => ticket.resolve({ url: '/api/tracking/exports/download?ticket=abc', fileName: 'gps.xlsx' }));
    await waitFor(() => expect(download).toBeEnabled());
  });

  it('a failed download ticket shows the server message and reloads the list', async () => {
    const user = userEvent.setup();
    exportsApi.list.mockResolvedValue(paged([view({ status: 3, fileName: 'a.xlsx', fileSizeBytes: '10' })]));
    exportsApi.ticket.mockRejectedValue(apiError(404, { statusCode: 404, code: 'EXPORT_EXPIRED', message: 'ไฟล์หมดอายุแล้ว' }));
    renderWithProviders(<Harness />);
    const files = screen.getByRole('region', { name: 'ไฟล์ของฉัน (24 ชม.)' });
    await user.click(await within(files).findByRole('button', { name: 'ดาวน์โหลด' }));
    expect(await within(files).findByRole('alert')).toHaveTextContent('ไฟล์หมดอายุแล้ว');
    await waitFor(() => expect(exportsApi.list).toHaveBeenCalledTimes(2));
    expect(triggerBrowserDownload).not.toHaveBeenCalled();
  });

  it('retries a failed export list and shows the recovered files', async () => {
    const user = userEvent.setup();
    exportsApi.list
      .mockRejectedValueOnce(apiError(503, { statusCode: 503, message: 'Service unavailable' }))
      .mockResolvedValue(paged([view({ status: 3, progress: 100, fileName: 'gps-history.xlsx', fileSizeBytes: '2048' })]));
    renderWithProviders(<Harness />);
    const files = screen.getByRole('region', { name: 'ไฟล์ของฉัน (24 ชม.)' });

    expect(await within(files).findByRole('alert')).toHaveTextContent('โหลดรายการไฟล์ไม่สำเร็จ');
    expect(within(files).queryByRole('button', { name: 'ดาวน์โหลด' })).not.toBeInTheDocument();

    await user.click(within(files).getByRole('button', { name: 'ลองใหม่' }));

    expect(await within(files).findByText('พร้อมดาวน์โหลด')).toBeInTheDocument();
    expect(within(files).getByText('2 KB')).toBeInTheDocument();
    expect(within(files).getByRole('button', { name: 'ดาวน์โหลด' })).toBeEnabled();
    expect(within(files).queryByRole('alert')).not.toBeInTheDocument();
    expect(exportsApi.list).toHaveBeenCalledTimes(2);
  });

  it('shows the server message when a file is already being made or the range is refused', async () => {
    const user = userEvent.setup();
    exportsApi.request
      .mockRejectedValueOnce(apiError(409, { statusCode: 409, code: 'GPS_EXPORT_IN_PROGRESS', message: 'มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน' }))
      .mockRejectedValueOnce(apiError(400, { statusCode: 400, code: 'INVALID_RANGE', message: 'ย้อนหลังได้ไม่เกิน 3 เดือน (เริ่มได้ตั้งแต่ 03/09/2026)' }));
    renderWithProviders(<Harness />);

    await user.click(createButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน');
    await user.click(createButton());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('ย้อนหลังได้ไม่เกิน 3 เดือน (เริ่มได้ตั้งแต่ 03/09/2026)'));
  });

  it('a create error clears once the dates change', async () => {
    const user = userEvent.setup();
    exportsApi.request.mockRejectedValue(apiError(409, { statusCode: 409, code: 'GPS_EXPORT_IN_PROGRESS', message: 'มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน' }));
    renderWithProviders(<Harness />);

    await user.click(createButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน');
    await user.click(screen.getByRole('button', { name: 'ช่วงวันที่' }));
    await user.click(screen.getByRole('button', { name: 'ล้างช่วงวันที่' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a create error clears when a camera is removed', async () => {
    const user = userEvent.setup();
    exportsApi.request.mockRejectedValue(apiError(409, { statusCode: 409, code: 'GPS_EXPORT_IN_PROGRESS', message: 'มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน' }));
    renderWithProviders(<Harness />);

    await user.click(createButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน');
    await user.click(screen.getByRole('button', { name: 'นำ SIM-0001 ออก' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a failed poll keeps the files already on screen', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    exportsApi.list
      .mockResolvedValueOnce(paged([view({ status: 2, progress: 40 })]))
      .mockRejectedValue(apiError(503, { statusCode: 503, message: 'Service unavailable' }));
    renderWithProviders(<Harness />);
    const files = screen.getByRole('region', { name: 'ไฟล์ของฉัน (24 ชม.)' });
    expect(await within(files).findByText('กำลังสร้าง 40%')).toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(exportsApi.list).toHaveBeenCalledTimes(2);
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
    expect(within(files).getByText('กำลังสร้าง 40%')).toBeInTheDocument();
    expect(within(files).queryByText('โหลดรายการไฟล์ไม่สำเร็จ')).toBeNull();
  });

  it('loads nothing while closed', () => {
    renderWithProviders(
      <GpsExportDialog open={false} onOpenChange={vi.fn()} initialDeviceId={null} initialFromDate={null} initialToDate={null} />,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(exportsApi.list).not.toHaveBeenCalled();
  });
});
