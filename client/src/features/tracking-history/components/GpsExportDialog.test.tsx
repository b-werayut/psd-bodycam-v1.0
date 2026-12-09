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
import { bangkokDateOf, bangkokInstant, shiftDay, type HistoryWindow } from '../historyRange';
import { GpsExportDialog } from './GpsExportDialog';

vi.mock('@/components/ui/date-time-picker', () => ({
  DateTimePicker: ({ id, label, value, min, max, onChange, ...props }: {
    id: string; label: string; value: string; min: string; max: string; onChange(value: string): void;
  }) => <input id={id} aria-label={label} type="datetime-local" value={value} min={min} max={max}
    onChange={(event) => onChange(event.target.value)} {...props} />,
}));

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
const today = bangkokDateOf(new Date());
const d1 = shiftDay(today, -1);
const d2 = shiftDay(today, -2);
const loadedRange: HistoryWindow = { from: `${d2}T02:15:12.000Z`, to: `${d1}T06:30:48.000Z` };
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

function Harness({ deviceId = '1', range = loadedRange }: {
  deviceId?: string | null;
  range?: HistoryWindow | null;
}) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>เปิด</button>
      <GpsExportDialog open={open} onOpenChange={setOpen}
        initialDeviceId={deviceId} initialRange={range} />
    </>
  );
}

function LoadedPageHarness() {
  const devices = useQuery({ queryKey: ['tracking', 'history-devices'], queryFn: historyApi.devices });
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" disabled={!devices.data} onClick={() => setOpen(true)}>เปิด</button>
      <GpsExportDialog open={open} onOpenChange={setOpen} initialDeviceId="1" initialRange={null} />
    </>
  );
}

const createButton = () => screen.getByRole('button', { name: 'สร้างไฟล์' });
const startInput = () => screen.getByLabelText('วันและเวลาเริ่มต้น');
const endInput = () => screen.getByLabelText('วันและเวลาสิ้นสุด');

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

  it('prefills the camera and the loaded range widened to whole minutes in Bangkok', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness range={loadedRange} />);
    expect(await screen.findByRole('checkbox', { name: /SIM-0001/ })).toBeChecked();
    expect(screen.getByText('1 / 30')).toBeInTheDocument();
    expect(startInput()).toHaveValue(`${d2}T09:15`);
    expect(endInput()).toHaveValue(`${d1}T13:31`);

    await user.click(createButton());
    await waitFor(() => expect(exportsApi.request).toHaveBeenCalledWith({
      deviceIds: ['1'], startAt: bangkokInstant(d2, '09:15'), endAt: bangkokInstant(d1, '13:31'),
    }));
  });

  it('starts without times when no range was loaded and asks for the missing edge', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness range={null} />);
    expect(await screen.findByRole('checkbox', { name: /SIM-0001/ })).toBeChecked();
    expect(startInput()).toHaveValue('');
    expect(endInput()).toHaveValue('');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(createButton()).toBeDisabled();

    fireEvent.change(startInput(), { target: { value: `${d1}T08:00` } });
    expect(endInput()).toHaveAccessibleDescription('กรุณาระบุวันและเวลาสิ้นสุด');
    expect(endInput()).toHaveAttribute('min', `${d1}T08:00`);
    fireEvent.change(startInput(), { target: { value: '' } });
    fireEvent.change(endInput(), { target: { value: `${d1}T10:00` } });
    expect(startInput()).toHaveAccessibleDescription('กรุณาระบุวันและเวลาเริ่มต้น');
    expect(createButton()).toBeDisabled();

    fireEvent.change(startInput(), { target: { value: `${d1}T08:00` } });
    await user.click(createButton());
    await waitFor(() => expect(exportsApi.request).toHaveBeenCalledWith({
      deviceIds: ['1'], startAt: bangkokInstant(d1, '08:00'), endAt: bangkokInstant(d1, '10:00'),
    }));
  });

  it('focuses the heading when the camera options have already loaded', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LoadedPageHarness />);
    const opener = screen.getByRole('button', { name: 'เปิด' });
    await waitFor(() => expect(opener).toBeEnabled());
    await user.click(opener);

    const dialog = await screen.findByRole('dialog', { name: 'Export ประวัติเส้นทาง (Excel)' });
    expect(within(dialog).getByRole('heading', { name: 'Export ประวัติเส้นทาง (Excel)' })).toHaveFocus();
  });

  it('filters cameras by name or code and keeps selections across searches', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness deviceId={null} range={loadedRange} />);
    expect(createButton()).toBeDisabled();
    const search = await screen.findByRole('searchbox');
    await waitFor(() => expect(search).toBeEnabled());

    await user.type(search, 'จำลอง');
    await user.click(screen.getByRole('checkbox', { name: /SIM-0001/ }));
    await user.clear(search);
    await user.type(search, 'sim-0002');
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    const second = screen.getByRole('checkbox', { name: /SIM-0002/ });
    second.focus();
    await user.keyboard(' ');
    expect(second).toBeChecked();
    expect(screen.getByText('2 / 30')).toBeInTheDocument();

    await user.click(createButton());
    await waitFor(() => expect(exportsApi.request).toHaveBeenCalledWith({
      deviceIds: ['1', '2'], startAt: bangkokInstant(d2, '09:15'), endAt: bangkokInstant(d1, '13:31'),
    }));
  });

  it('shows an empty result when no camera matches the search', async () => {
    renderWithProviders(<Harness deviceId={null} />);
    await screen.findByRole('checkbox', { name: /SIM-0001/ });

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'no-matching-camera' } });

    expect(screen.getByText('ไม่พบกล้องที่ตรงกับคำค้นหา')).toBeVisible();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(createButton()).toBeDisabled();
  });

  it('retries a failed camera load and restores the preselected camera', async () => {
    const user = userEvent.setup();
    vi.mocked(historyApi.devices).mockRejectedValueOnce(new Error('Camera service unavailable'));
    renderWithProviders(<Harness range={loadedRange} />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('โหลดรายการกล้องไม่สำเร็จ');
    expect(createButton()).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'ลองใหม่' }));

    expect(await screen.findByRole('checkbox', { name: /SIM-0001/ })).toBeChecked();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(createButton()).toBeEnabled();
  });

  it('limits the selection to 30 cameras and still lets users uncheck them', async () => {
    renderWithProviders(<Harness />);
    const options = await screen.findAllByRole('checkbox');
    options.slice(1, 30).forEach((box) => fireEvent.click(box));
    const last = screen.getByRole('checkbox', { name: /SIM-0031/ });
    expect(last).toBeDisabled();
    expect(screen.getByText('30 / 30')).toBeInTheDocument();
    expect(screen.getByText('เลือกได้สูงสุด 30 กล้อง')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: /SIM-0001/ }));
    expect(screen.getByText('29 / 30')).toBeInTheDocument();
    expect(last).toBeEnabled();
  });

  it('cannot create a file after unchecking the last selected camera', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness />);
    await user.click(await screen.findByRole('checkbox', { name: /SIM-0001/ }));
    expect(screen.getByText('0 / 30')).toBeInTheDocument();
    expect(createButton()).toBeDisabled();
    const form = createButton().closest('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form!);
    expect(exportsApi.request).not.toHaveBeenCalled();
  });

  it('blocks reversed times, future times and dates outside retention and accepts a correction', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness range={loadedRange} />);
    const start = startInput();
    const end = endInput();
    fireEvent.change(end, { target: { value: `${d2}T08:00` } });
    expect(end).toHaveAccessibleDescription('เวลาสิ้นสุดต้องหลังเวลาเริ่มต้น');
    expect(end).toBeInvalid();
    expect(createButton()).toBeDisabled();

    fireEvent.change(end, { target: { value: '2999-12-31T12:00' } });
    expect(end).toHaveAccessibleDescription('วันและเวลาต้องไม่เกินเวลาปัจจุบัน');
    expect(createButton()).toBeDisabled();

    fireEvent.change(end, { target: { value: `${d2}T15:00` } });
    fireEvent.change(start, { target: { value: '2020-01-01T00:00' } });
    expect(start).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent(/เลือกเวลาเริ่มต้นตั้งแต่/);
    expect(createButton()).toBeDisabled();

    fireEvent.change(start, { target: { value: `${d2}T09:45` } });
    expect(screen.queryByRole('alert')).toBeNull();
    await user.click(createButton());
    await waitFor(() => expect(exportsApi.request).toHaveBeenCalledWith({
      deviceIds: ['1'], startAt: bangkokInstant(d2, '09:45'), endAt: bangkokInstant(d2, '15:00'),
    }));
  });

  it('shows the range error when none of the selected cameras has GPS data and keeps the inputs', async () => {
    const user = userEvent.setup();
    exportsApi.request.mockRejectedValue(apiError(400, { code: 'GPS_EXPORT_NO_DATA', message: 'No GPS data' }));
    renderWithProviders(<Harness range={loadedRange} />);
    await waitFor(() => expect(createButton()).toBeEnabled());
    await user.click(createButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(/ไม่พบข้อมูล GPS ของกล้องที่เลือก/);
    expect(startInput()).toHaveValue(`${d2}T09:15`);
    expect(await screen.findByRole('checkbox', { name: /SIM-0001/ })).toBeChecked();

    fireEvent.change(endInput(), { target: { value: `${d1}T14:00` } });
    expect(screen.queryByRole('alert')).toBeNull();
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
    await waitFor(() => expect(exportsApi.request).toHaveBeenCalledWith({ deviceIds: ['1'], startAt: expect.any(String), endAt: expect.any(String) }));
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

  it('labels exports with their exact Bangkok timestamps when the API returns them', async () => {
    const { from: startAt, to: endAt } = loadedRange;
    exportsApi.list.mockResolvedValue(paged([
      view({ status: 3, fromDate: d2, toDate: d1, startAt, endAt }),
      view({ id: '8', status: 3, fromDate: d2, toDate: d2, startAt, endAt: `${d2}T06:30:48.000Z` }),
    ]));
    renderWithProviders(<Harness />);
    const from = formatDayMonthYear(startAt, 'th');
    const to = formatDayMonthYear(endAt, 'th');
    expect(await screen.findByText(`${from} 09:15:12 – ${to} 13:30:48`)).toBeInTheDocument();
    expect(screen.getByText(`${from} · 09:15:12 – 13:30:48`)).toBeInTheDocument();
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
      .mockRejectedValueOnce(apiError(400, { statusCode: 400, code: 'INVALID_RANGE', message: 'ย้อนหลังได้ไม่เกิน 3 เดือน เริ่มได้ตั้งแต่ 03/09/2026' }));
    renderWithProviders(<Harness />);

    await user.click(createButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน');
    await user.click(createButton());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('ย้อนหลังได้ไม่เกิน 3 เดือน เริ่มได้ตั้งแต่ 03/09/2026'));
  });

  it('a create error clears once the dates change', async () => {
    const user = userEvent.setup();
    exportsApi.request.mockRejectedValue(apiError(409, { statusCode: 409, code: 'GPS_EXPORT_IN_PROGRESS', message: 'มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน' }));
    renderWithProviders(<Harness />);

    await user.click(createButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน');
    fireEvent.change(endInput(), { target: { value: d1 + 'T14:00' } });
    expect(screen.queryByText('มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน')).toBeNull();
  });

  it('a create error clears when a camera is removed', async () => {
    const user = userEvent.setup();
    exportsApi.request.mockRejectedValue(apiError(409, { statusCode: 409, code: 'GPS_EXPORT_IN_PROGRESS', message: 'มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน' }));
    renderWithProviders(<Harness />);

    await user.click(createButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน');
    await user.click(screen.getByRole('checkbox', { name: /SIM-0001/ }));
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
      <GpsExportDialog open={false} onOpenChange={vi.fn()} initialDeviceId={null} initialRange={null} />,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(exportsApi.list).not.toHaveBeenCalled();
  });
});
