import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { deviceCodeSchema, deviceIdSchema } from '@/lib/deviceIdentity';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bangkokDateOf, shiftDay } from '@/features/tracking-history/historyRange';
import { apiError, renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { streamingApi, type RecordingFile, type WallDevice } from '../streaming/streaming.api';
import { workOrdersApi, type WorkOrderRow } from '../work-orders/workOrders.api';
import { EvidencePage } from './EvidencePage';
import { evidenceExportsApi } from './evidenceExports.api';

vi.mock('@/components/ui/date-time-picker', () => import('@/test/nativeDateTimePicker'));
vi.mock('../streaming/components/StreamPlayer', () => ({
  StreamPlayer: ({
    device,
    playback,
    metadataAction,
  }: {
    device: { deviceCode: string };
    playback?: { startAt: string; endAt: string };
    metadataAction?: ReactNode;
  }) => (
    <div data-testid="player" data-device={device.deviceCode} data-start={playback?.startAt} data-end={playback?.endAt}>{metadataAction}</div>
  ),
}));
vi.mock('../streaming/streaming.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../streaming/streaming.api')>();
  return { ...actual, streamingApi: { ...actual.streamingApi, devices: vi.fn(), recordings: vi.fn() } };
});

vi.mock('../work-orders/workOrders.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../work-orders/workOrders.api')>();
  return { ...actual, workOrdersApi: { ...actual.workOrdersApi, list: vi.fn() } };
});

const workOrder = (id: string, from: string, to: string | null, deviceId = '1', title = 'ตรวจพื้นที่'): WorkOrderRow => ({
  id, workOrderNo: `WO-${id}`, title, status: 2, needsReview: false, team: null, leader: null,
  booking: { id, externalJobNo: null, doNo: null, shNo: null, plannedStartAt: null, plannedEndAt: null, siteName: null, detail: false },
  workWindow: { from, to }, openedAt: from, closedAt: to, lastActivityAt: null, rowVersion: 1,
  cameras: [{ deviceId, deviceRef: `CAM-${deviceId}`, deviceCode: `CAM-${deviceId}`, name: null, platformState: 'online', platformStatusFetchedAt: null, fromSession: false }],
});

const device = (id: string, code: string, extra: Partial<WallDevice> = {}): WallDevice => ({
  id: deviceIdSchema.parse(id),
  deviceCode: deviceCodeSchema.parse(code),
  name: `กล้อง ${code}`,
  platformState: 'online',
  status: 1,
  streamingEnabled: true,
  ...extra,
});

const TODAY = bangkokDateOf(new Date());
const NOW_DAY = shiftDay(TODAY, -1);
const file = (startAt: string, endAt: string, extra: Partial<RecordingFile> = {}): RecordingFile => ({
  startAt,
  endAt,
  durationSeconds: (Date.parse(endAt) - Date.parse(startAt)) / 1000,
  workOrder: null,
  ...extra,
});
const at = (hhmm: string, day = NOW_DAY) => new Date(`${day}T${hhmm}:00+07:00`).toISOString();

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.search}</output>;
}

const renderAt = (search = '') =>
  renderWithProviders(
    <MemoryRouter initialEntries={[`/evidence${search}`]}>
      <Routes>
        <Route
          path="/evidence"
          element={
            <>
              <EvidencePage />
              <LocationProbe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );

const fileButtons = () => within(screen.getByRole('list', { name: 'ช่วงวิดีโอที่บันทึกไว้ทั้งหมด' })).getAllByRole('button', { name: /^เลือกวิดีโอ/ });
const fileRows = () => within(screen.getByRole('list', { name: 'ช่วงวิดีโอที่บันทึกไว้ทั้งหมด' })).getAllByRole('listitem');
const watch = () => userEvent.click(screen.getByRole('button', { name: 'ดูย้อนหลัง' }));
const readyList = () => screen.findByRole('list', { name: 'ช่วงวิดีโอที่บันทึกไว้ทั้งหมด' });
const chooseWorkOrder = async (no: string) => {
  const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
  await waitFor(() => expect(picker).toBeEnabled());
  await userEvent.click(picker);
  await userEvent.click(screen.getByRole('option', { name: new RegExp(no) }));
};
const chooseDay = async (day: string) => {
  await userEvent.click(screen.getByRole('button', { name: 'ช่วงวันที่' }));
  const picker = screen.getByRole('dialog', { name: 'ช่วงวันที่' });
  const selector = `[data-day="${new Date(`${day}T12:00:00`).toLocaleDateString()}"]`;
  if (!picker.querySelector(selector)) await userEvent.click(within(picker).getByRole('button', { name: 'ไปเดือนก่อนหน้า' }));
  const cell = picker.querySelector<HTMLElement>(selector);
  if (!cell) throw new Error(`Day ${day} is not displayed`);
  await userEvent.click(cell);
  await userEvent.click(cell);
  await userEvent.click(within(picker).getByRole('button', { name: 'ยืนยัน' }));
};

describe('EvidencePage daily segments', () => {
  beforeEach(() => {
    signIn(['playback:view', 'devices:read', 'work-orders:read']);
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [], page: 1, pageSize: 100, total: 0 });
    vi.mocked(streamingApi.devices).mockResolvedValue([device('1', 'CAM-1'), device('2', 'CAM-2', { status: 4 })]);
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [file(at('00:30'), at('00:45'))], from: '', to: '' });
  });
  afterEach(() => { signOut(); vi.restoreAllMocks(); vi.clearAllMocks(); });

  it.each(['', '?deviceId=1'])('shows the empty day scale before a date is chosen (%s)', async (search) => {
    renderAt(search);
    const timeline = await screen.findByRole('region', { name: 'แถบเวลาวิดีโอ' });
    expect(await within(timeline).findByText(search ? 'เลือกช่วงวันที่เพื่อดูรายการวิดีโอ' : 'เลือกกล้องเพื่อค้นหาวิดีโอ')).toBeInTheDocument();
    expect(timeline).toHaveTextContent('00:00');
    expect(timeline).toHaveTextContent('24:00');
    expect(within(timeline).queryByRole('button')).toBeNull();
    expect(streamingApi.recordings).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'ดูย้อนหลัง' })).toBeDisabled();
  });

  it('automatically loads the selected full day without a work-order filter', async () => {
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    expect(streamingApi.recordings).toHaveBeenCalledExactlyOnceWith({ deviceId: '1', from: at('00:00'), to: at('00:00', TODAY) });
    expect(screen.getByRole('combobox', { name: 'ใบงานของกล้อง' })).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'ดูทุกช่วงในเวลาที่เลือก' })).toBeNull();
    expect(screen.queryByTestId('player')).toBeNull();
    expect(within(screen.getByRole('region', { name: 'วิดีโอในช่วงวันที่เลือก' })).getByText('24:00')).toBeInTheDocument();
  });

  it('loads the inclusive multi-day date range and keeps playback gated by Watch', async () => {
    const previous = shiftDay(NOW_DAY, -1);
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [
      file(at('00:30', previous), at('00:45', previous)), file(at('00:30'), at('00:45')),
    ], from: '', to: '' });
    renderAt(`?deviceId=1&fromDate=${previous}&toDate=${NOW_DAY}`);
    await readyList();
    expect(streamingApi.recordings).toHaveBeenCalledExactlyOnceWith({ deviceId: '1', from: at('00:00', previous), to: at('00:00', TODAY) });
    expect(fileButtons()).toHaveLength(2);
    expect(fileRows()[0]).toHaveTextContent('00:30:00 – 00:45:00');
    expect(fileRows()[1]).toHaveTextContent('00:30:00 – 00:45:00');
    await userEvent.click(fileButtons()[1]!);
    expect(screen.queryByTestId('player')).toBeNull();
    await watch();
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('00:30'));
  });

  it('closes playback while keeping the selected recording available to reopen', async () => {
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    expect(screen.queryByRole('button', { name: 'ปิดวิดีโอ' })).toBeNull();
    await userEvent.click(fileButtons()[0]!);
    await watch();
    expect(await screen.findByTestId('player')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'ปิดวิดีโอ' }));
    expect(screen.queryByTestId('player')).toBeNull();
    expect(screen.queryByRole('button', { name: 'ปิดวิดีโอ' })).toBeNull();
    expect(fileButtons()[0]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'ดูย้อนหลัง' })).toBeEnabled();
    await watch();
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('00:30'));
    expect(streamingApi.recordings).toHaveBeenCalledTimes(1);
  });

  it('requires a camera before loading recordings or work orders', async () => {
    renderAt();
    expect(await screen.findByText('เลือกกล้องและช่วงวันที่ แล้วเลือกวิดีโอที่ต้องการดู')).toBeInTheDocument();
    expect(workOrdersApi.list).not.toHaveBeenCalled();
    expect(streamingApi.recordings).not.toHaveBeenCalled();
  });

  it('labels multiple work-order overlaps and their times without trimming playback', async () => {
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [
      workOrder('PART', at('00:35'), at('00:40')),
      workOrder('OPEN', at('00:40'), null),
      workOrder('BOUNDARY', at('00:00'), at('00:30')),
      workOrder('OTHER', at('00:30'), at('00:45'), '2'),
    ], page: 1, pageSize: 100, total: 4 });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    await waitFor(() => expect(fileRows()[0]).toHaveTextContent('WO-PART'));
    expect(fileRows()[0]).toHaveTextContent('00:35:00 – 00:40:00');
    expect(within(fileRows()[0]!).getByRole('button', { name: /เลือกช่วงใบงาน WO-PART/ })).toHaveAttribute('title', expect.stringContaining('ตรวจพื้นที่'));
    expect(fileRows()[0]).toHaveTextContent('WO-OPEN');
    expect(fileRows()[0]).toHaveTextContent('00:40:00 – 00:45:00');
    expect(fileRows()[0]).not.toHaveTextContent('WO-BOUNDARY');
    expect(fileRows()[0]).not.toHaveTextContent('WO-OTHER');
    await userEvent.click(fileButtons()[0]!);
    await watch();
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('00:30'));
    expect(screen.getByTestId('player')).toHaveAttribute('data-end', at('00:45'));
    expect(screen.queryByRole('region', { name: 'ช่วงวิดีโอที่เลือก' })).toBeNull();
    expect(streamingApi.recordings).toHaveBeenCalledTimes(1);
  });

  it('selects and plays only the chosen work period inside a long segment', async () => {
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [file(at('09:00'), at('18:00'))], from: '', to: '' });
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [
      workOrder('MORNING', at('08:30'), at('10:00'), '1', 'งานเช้า'),
      workOrder('AFTERNOON', at('13:00'), at('14:00'), '1', 'งานบ่าย'),
      workOrder('EVENING', at('17:00'), at('19:00'), '1', 'งานเย็น'),
    ], page: 1, pageSize: 100, total: 3 });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    const morning = await within(fileRows()[0]!).findByRole('button', { name: /เลือกช่วงใบงาน WO-MORNING/ });
    await userEvent.click(morning);
    expect(within(fileRows()[0]!).getAllByRole('button')).toHaveLength(4);
    expect(morning).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('combobox', { name: 'ใบงานของกล้อง' })).toHaveValue('WO-MORNING · งานเช้า');
    expect(fileRows()[0]).toHaveTextContent('09:00:00 – 18:00:00');
    expect(fileButtons()[0]).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('player')).toBeNull();
    expect(screen.getByRole('region', { name: 'วิดีโอในช่วงวันที่เลือก' })).toHaveTextContent('09:00:00 – 10:00:00');
    await watch();
    const first = await screen.findByTestId('player');
    expect(first).toHaveAttribute('data-start', at('09:00'));
    expect(first).toHaveAttribute('data-end', at('10:00'));
    await chooseWorkOrder('WO-AFTERNOON');
    expect(screen.getByTestId('player')).toBe(first);
    await watch();
    expect(screen.getByTestId('player')).toHaveAttribute('data-start', at('13:00'));
    expect(screen.getByTestId('player')).toHaveAttribute('data-end', at('14:00'));
    await chooseWorkOrder('WO-EVENING');
    await watch();
    expect(screen.getByTestId('player')).toHaveAttribute('data-start', at('17:00'));
    expect(screen.getByTestId('player')).toHaveAttribute('data-end', at('18:00'));
    await userEvent.click(fileButtons()[0]!);
    expect(screen.getByRole('combobox', { name: 'ใบงานของกล้อง' })).toHaveValue('');
    await watch();
    expect(screen.getByTestId('player')).toHaveAttribute('data-start', at('09:00'));
    expect(screen.getByTestId('player')).toHaveAttribute('data-end', at('18:00'));
    expect(streamingApi.recordings).toHaveBeenCalledTimes(1);
  });

  it('selects work-order playback by title while keeping every recording and its full bounds visible', async () => {
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [file(at('00:30'), at('00:45')), file(at('01:00'), at('01:15'))], from: '', to: '' });
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [
      workOrder('TARGET', at('00:35'), at('00:40'), '1', 'ปฏิบัติงานสำคัญ'),
      workOrder('OTHER', at('01:00'), at('02:00'), '1', 'ตรวจพื้นที่ทั่วไป'),
      workOrder('OLD', at('01:00', shiftDay(NOW_DAY, -1)), at('02:00', shiftDay(NOW_DAY, -1))),
    ], page: 1, pageSize: 100, total: 3 });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
    await waitFor(() => expect(picker).toBeEnabled());
    await userEvent.click(picker);
    expect(screen.queryByRole('option', { name: /WO-OLD/ })).toBeNull();
    await userEvent.type(picker, 'สำคัญ');
    expect(streamingApi.recordings).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('option', { name: /WO-OTHER/ })).toBeNull();
    await userEvent.click(screen.getByRole('option', { name: /WO-TARGET/ }));
    await readyList();
    expect(streamingApi.recordings).toHaveBeenCalledExactlyOnceWith({ deviceId: '1', from: at('00:00'), to: at('00:00', TODAY) });
    expect(fileButtons()).toHaveLength(2);
    expect(fileRows()[0]).toHaveTextContent('00:30:00 – 00:45:00');
    expect(fileRows()[0]).toHaveTextContent('00:35:00 – 00:40:00');
    expect(fileRows()[1]).toHaveTextContent('01:00:00 – 01:15:00');
    expect(screen.queryByTestId('player')).toBeNull();
    await watch();
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('00:35'));
    expect(screen.getByTestId('player')).toHaveAttribute('data-end', at('00:40'));
    await userEvent.click(screen.getByRole('button', { name: 'ล้างใบงาน' }));
    await readyList();
    expect(screen.getByTestId('player')).toHaveAttribute('data-start', at('00:35'));
    expect(screen.getByRole('button', { name: 'ดูย้อนหลัง' })).toBeDisabled();
    expect(fileRows()[0]).toHaveTextContent('00:30:00 – 00:45:00');
    expect(picker).toHaveValue('');
  });

  it('watches one work-order interval spanning several source files without filtering the list', async () => {
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [
      file(at('08:00'), at('08:30')), file(at('09:00'), at('10:00')), file(at('10:00'), at('11:00')),
    ], from: '', to: '' });
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [workOrder('SPAN', at('09:30'), at('10:30'))], page: 1, pageSize: 100, total: 1 });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    await chooseWorkOrder('WO-SPAN');
    expect(fileButtons()).toHaveLength(3);
    expect(fileRows()[0]).toHaveTextContent('นอกช่วงใบงาน');
    expect(fileRows()[1]).toHaveTextContent('09:30:00 – 10:00:00');
    expect(fileRows()[2]).toHaveTextContent('10:00:00 – 10:30:00');
    expect(screen.queryByTestId('player')).toBeNull();
    await watch();
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('09:30'));
    expect(screen.getByTestId('player')).toHaveAttribute('data-end', at('10:30'));
    expect(streamingApi.recordings).toHaveBeenCalledTimes(1);
  });

  it('keeps all files available when the chosen work period has no recordings', async () => {
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [workOrder('MISSING', at('12:00'), at('13:00'))], page: 1, pageSize: 100, total: 1 });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    await chooseWorkOrder('WO-MISSING');
    expect(screen.getByText('ไม่พบวิดีโอในช่วงเวลาของใบงานนี้')).toBeInTheDocument();
    expect(fileButtons()).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'ดูย้อนหลัง' })).toBeDisabled();
    await userEvent.click(fileButtons()[0]!);
    await watch();
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('00:30'));
  });

  it('allows a 36-hour work period and keeps longer work orders within the playback limit', async () => {
    const previous = shiftDay(NOW_DAY, -1);
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [file(at('00:00', previous), at('00:00', TODAY))], from: '', to: '' });
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [
      workOrder('EXACT', at('00:00', previous), at('12:00')),
      workOrder('LONG', at('00:00', previous), at('00:00', TODAY)),
    ], page: 1, pageSize: 100, total: 2 });
    renderAt(`?deviceId=1&fromDate=${previous}&toDate=${NOW_DAY}`);
    await readyList();
    await chooseWorkOrder('WO-EXACT');
    await watch();
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('00:00', previous));
    expect(screen.getByTestId('player')).toHaveAttribute('data-end', at('12:00'));
    await chooseWorkOrder('WO-LONG');
    expect(screen.getByRole('button', { name: 'ดูย้อนหลัง' })).toBeDisabled();
    expect(screen.getByText('ช่วงใบงานยาวเกิน 36 ชั่วโมง เลือกวิดีโอจากรายการเพื่อดูทีละช่วง')).toBeInTheDocument();
    expect(fileButtons()).toHaveLength(2);
    await userEvent.click(fileButtons()[1]!);
    await watch();
    expect(screen.getByTestId('player')).toHaveAttribute('data-start', at('12:00'));
    expect(screen.getByTestId('player')).toHaveAttribute('data-end', at('00:00', TODAY));
    expect(streamingApi.recordings).toHaveBeenCalledTimes(1);
  });

  it('uses the loaded date snapshot without a new metadata query when an open work order is chosen later', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      vi.setSystemTime(new Date('2026-11-26T09:00:00+07:00'));
      vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [file(at('08:30', '2026-11-26'), at('08:40', '2026-11-26'))], from: '', to: '' });
      vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [workOrder('OPEN', at('08:00', '2026-11-26'), null)], page: 1, pageSize: 100, total: 1 });
      renderAt('?deviceId=1&date=2026-11-26');
      await readyList();
      const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
      await waitFor(() => expect(picker).toBeEnabled());
      act(() => { vi.advanceTimersByTime(2 * 3_600_000); });
      fireEvent.click(picker);
      fireEvent.click(await screen.findByRole('option', { name: /WO-OPEN/ }));
      expect(streamingApi.recordings).toHaveBeenCalledExactlyOnceWith({ deviceId: '1', from: at('00:00', '2026-11-26'), to: at('09:00', '2026-11-26') });
      fireEvent.click(screen.getByRole('button', { name: 'ดูย้อนหลัง' }));
      expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('08:30', '2026-11-26'));
      expect(screen.getByTestId('player')).toHaveAttribute('data-end', at('08:40', '2026-11-26'));
    } finally { vi.useRealTimers(); }
  });

  it('bounds trimmed downloads to the work period selected inside a segment', async () => {
    signIn(['playback:view', 'devices:read', 'work-orders:read', 'evidence:export', 'evidence:download']);
    vi.spyOn(evidenceExportsApi, 'policy').mockResolvedValue({ maxMinutes: 120 });
    const request = vi.spyOn(evidenceExportsApi, 'request').mockResolvedValue({
      id: 'export-1', status: 3, progress: 100, fileName: 'evidence_CAM-1.mp4', fileSizeBytes: '15728640',
      startAt: at('00:36'), endAt: at('00:37'), expiresAt: null, errorMessage: null, mediaSeconds: 60, incomplete: false,
    });
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [workOrder('TARGET', at('00:35'), at('00:40'))], page: 1, pageSize: 100, total: 1 });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    await chooseWorkOrder('WO-TARGET');
    await userEvent.click(screen.getByRole('button', { name: 'ดาวน์โหลด MP4' }));
    const from = screen.getByLabelText('เริ่มต้น'), to = screen.getByLabelText('สิ้นสุด');
    expect(from).toHaveValue(`${NOW_DAY}T00:35`);
    expect(to).toHaveValue(`${NOW_DAY}T00:40`);
    expect(from).toHaveAttribute('min', `${NOW_DAY}T00:35:00`);
    expect(to).toHaveAttribute('max', `${NOW_DAY}T00:40:00`);
    fireEvent.change(from, { target: { value: `${NOW_DAY}T00:34:59` } });
    expect(screen.getByRole('button', { name: 'ยืนยันดาวน์โหลด' })).toBeDisabled();
    fireEvent.change(from, { target: { value: `${NOW_DAY}T00:36:00` } });
    fireEvent.change(to, { target: { value: `${NOW_DAY}T00:37:00` } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'ยืนยันดาวน์โหลด' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'ยืนยันดาวน์โหลด' }));
    expect(request).toHaveBeenCalledExactlyOnceWith({ deviceCode: 'CAM-1', startAt: at('00:36'), endAt: at('00:37') });
    expect(screen.queryByTestId('player')).toBeNull();
    expect(await screen.findByRole('button', { name: `ดาวน์โหลด WO-TARGET_${NOW_DAY}.mp4 (15 MB)` })).toBeInTheDocument();
    await userEvent.click(fileButtons()[0]!);
    expect(screen.queryByRole('region', { name: 'สถานะดาวน์โหลด MP4' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'ดาวน์โหลด MP4' }));
    expect(screen.getByLabelText('เริ่มต้น')).toHaveAttribute('min', `${NOW_DAY}T00:30:00`);
    expect(screen.getByLabelText('สิ้นสุด')).toHaveAttribute('max', `${NOW_DAY}T00:45:00`);
  });

  it('clears the work-order filter when the date range changes', async () => {
    const previous = shiftDay(NOW_DAY, -1);
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [workOrder('TARGET', at('00:35'), at('00:40'))], page: 1, pageSize: 100, total: 1 });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
    await waitFor(() => expect(picker).toBeEnabled());
    await userEvent.click(picker);
    await userEvent.click(screen.getByRole('option', { name: /WO-TARGET/ }));
    await readyList();
    await chooseDay(previous);
    await waitFor(() => expect(streamingApi.recordings).toHaveBeenLastCalledWith({ deviceId: '1', from: at('00:00', previous), to: at('00:00') }));
    expect(picker).toHaveValue('');
    await chooseDay(NOW_DAY);
    await waitFor(() => expect(streamingApi.recordings).toHaveBeenLastCalledWith({ deviceId: '1', from: at('00:00'), to: at('00:00', TODAY) }));
    expect(picker).toHaveValue('');
  });

  it('marks outside work periods only after work orders are available', async () => {
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    await waitFor(() => expect(fileRows()[0]).toHaveTextContent('นอกช่วงใบงาน'));
  });

  it('keeps recordings available without work-order permission and does not claim outside work periods', async () => {
    signIn(['playback:view', 'devices:read']);
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    expect(workOrdersApi.list).not.toHaveBeenCalled();
    expect(fileRows()[0]).not.toHaveTextContent('นอกช่วงใบงาน');
    expect(screen.getByRole('combobox', { name: 'ใบงานของกล้อง' })).toHaveAttribute('placeholder', 'ไม่มีสิทธิ์ดูข้อมูลใบงาน');
  });

  it('does not claim outside work periods while work orders are pending', async () => {
    vi.mocked(workOrdersApi.list).mockReturnValue(new Promise(() => {}));
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    expect(fileRows()[0]).not.toHaveTextContent('นอกช่วงใบงาน');
    expect(screen.getByText('กำลังโหลดช่วงใบงาน…')).toBeInTheDocument();
  });

  it('selects segments without opening playback and only switches after the watch action', async () => {
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [file(at('00:30'), at('00:45')), file(at('01:00'), at('01:10'))], from: '', to: '' });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    expect(screen.getByRole('button', { name: 'ดูย้อนหลัง' })).toBeDisabled();
    for (const row of [fileButtons()[0]!, fileButtons()[1]!, fileButtons()[0]!]) await userEvent.click(row);
    expect(screen.queryByTestId('player')).toBeNull();
    await watch();
    const first = await screen.findByTestId('player');
    expect(first).toHaveAttribute('data-start', at('00:30'));
    expect(screen.getByRole('button', { name: 'ดูย้อนหลัง' })).toBeDisabled();
    await userEvent.click(fileButtons()[1]!);
    expect(screen.getByTestId('player')).toBe(first);
    expect(fileButtons()[1]).toHaveAttribute('aria-pressed', 'true');
    await watch();
    expect(screen.getByTestId('player')).not.toBe(first);
    expect(screen.getByTestId('player')).toHaveAttribute('data-start', at('01:00'));
    expect(streamingApi.recordings).toHaveBeenCalledTimes(1);
  });

  it('selects a timeline interval by keyboard without opening playback until confirmed', async () => {
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    const interval = within(screen.getByRole('group', { name: 'ช่วงไฟล์บนแถบเวลา' })).getByRole('button', { name: /00:30/ });
    interval.focus(); await userEvent.keyboard('{Enter}');
    expect(screen.queryByTestId('player')).toBeNull();
    expect(interval).toHaveAttribute('aria-pressed', 'true');
    expect(fileButtons()[0]).toHaveAttribute('aria-pressed', 'true');
    await watch();
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('00:30'));
  });

  it('clips midnight-crossing files and work periods to the chosen day', async () => {
    const previous = shiftDay(NOW_DAY, -1);
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [file(at('23:30', previous), at('00:45'))], from: '', to: '' });
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [workOrder('NIGHT', at('23:45', previous), at('00:10'))], page: 1, pageSize: 100, total: 1 });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    await waitFor(() => expect(fileRows()[0]).toHaveTextContent('00:00:00 – 00:10:00'));
    await userEvent.click(fileButtons()[0]!);
    await watch();
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('00:00'));
    expect(screen.getByTestId('player')).toHaveAttribute('data-end', at('00:45'));
  });

  it('keeps the active video and selection while hiding and restoring filters', async () => {
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    await userEvent.click(fileButtons()[0]!);
    await watch();
    const player = await screen.findByTestId('player');
    await userEvent.click(screen.getByRole('button', { name: 'ซ่อนตัวกรองและรายการวิดีโอ' }));
    expect(screen.getByTestId('player')).toBe(player);
    expect(screen.getByRole('button', { name: 'ดูย้อนหลัง' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'แสดงตัวกรองและรายการวิดีโอ' }));
    expect(screen.getByTestId('player')).toBe(player);
    expect(fileButtons()[0]).toHaveAttribute('aria-pressed', 'true');
    expect(streamingApi.recordings).toHaveBeenCalledTimes(1);
  });

  it('resets playback and loads the new day immediately on selection', async () => {
    const previous = shiftDay(NOW_DAY, -1);
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    await userEvent.click(fileButtons()[0]!);
    await watch();
    await screen.findByTestId('player');
    await chooseDay(previous);
    await waitFor(() => expect(streamingApi.recordings).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('player')).toBeNull();
    expect(streamingApi.recordings).toHaveBeenLastCalledWith({ deviceId: '1', from: at('00:00', previous), to: at('00:00') });
    expect(screen.getByTestId('location')).toHaveTextContent(`fromDate=${previous}`);
    expect(screen.getByTestId('location')).not.toHaveTextContent('from=');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('resets playback and reloads segments and work orders when changing cameras', async () => {
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    await userEvent.click(fileButtons()[0]!);
    await watch();
    const first = await screen.findByTestId('player');
    await userEvent.click(screen.getByRole('combobox', { name: 'กล้อง' }));
    await userEvent.click(screen.getByRole('option', { name: /CAM-2/ }));
    await waitFor(() => expect(streamingApi.recordings).toHaveBeenCalledTimes(2));
    expect(workOrdersApi.list).toHaveBeenCalledWith({ deviceId: '2', page: 1, pageSize: 100 });
    expect(first).not.toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('deviceId=2');
  });

  it('shows an empty day', async () => {
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [], from: '', to: '' });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    expect(await screen.findByText('ไม่พบวิดีโอของกล้องนี้ในช่วงวันที่เลือก')).toBeInTheDocument();
  });

  it('retries a failed daily recording search', async () => {
    vi.mocked(streamingApi.recordings).mockRejectedValueOnce(apiError(502, { code: 'RECORDING_SEARCH_FAILED', message: 'ค้นไม่สำเร็จ' }))
      .mockResolvedValueOnce({ data: [file(at('00:30'), at('00:45'))], from: '', to: '' });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await userEvent.click(await screen.findByRole('button', { name: 'ลองอีกครั้ง' }));
    await readyList();
    expect(streamingApi.recordings).toHaveBeenCalledTimes(2);
  });

  it('keeps playback during work-order failure and retries labels independently', async () => {
    vi.mocked(workOrdersApi.list).mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce({ data: [workOrder('RETRY', at('00:35'), at('00:40'))], page: 1, pageSize: 100, total: 1 });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    const retry = await screen.findByRole('button', { name: 'ลองโหลดใบงานอีกครั้ง' });
    await readyList();
    expect(fileRows()[0]).not.toHaveTextContent('นอกช่วงใบงาน');
    await userEvent.click(fileButtons()[0]!);
    await watch();
    const player = await screen.findByTestId('player');
    await userEvent.click(retry);
    await waitFor(() => expect(fileRows()[0]).toHaveTextContent('WO-RETRY'));
    expect(screen.getByTestId('player')).toBe(player);
    expect(streamingApi.recordings).toHaveBeenCalledTimes(1);
  });

  it('waits for a date before loading recordings or work orders after choosing a camera', async () => {
    renderAt();
    const camera = screen.getByRole('combobox', { name: 'กล้อง' });
    await waitFor(() => expect(camera).toBeEnabled());
    await userEvent.click(camera);
    await userEvent.click(screen.getByRole('option', { name: /CAM-1/ }));
    const workOrderPicker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
    expect(await screen.findByText('เลือกกล้องและช่วงวันที่ แล้วเลือกวิดีโอที่ต้องการดู')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('?deviceId=1');
    expect(screen.getByTestId('location')).not.toHaveTextContent('Date=');
    expect(screen.getByRole('button', { name: 'ช่วงวันที่' })).toHaveTextContent('เลือกช่วงวันที่');
    expect(workOrderPicker).toBeDisabled();
    expect(workOrderPicker).toHaveAttribute('placeholder', 'เลือกช่วงวันที่ก่อนค้นหาใบงาน');
    expect(streamingApi.recordings).not.toHaveBeenCalled();
    expect(workOrdersApi.list).not.toHaveBeenCalled();
    await chooseDay(NOW_DAY);
    await readyList();
    expect(streamingApi.recordings).toHaveBeenCalledExactlyOnceWith({ deviceId: '1', from: at('00:00'), to: at('00:00', TODAY) });
    expect(workOrdersApi.list).toHaveBeenCalledWith({ deviceId: '1', page: 1, pageSize: 100 });
    expect(screen.getByTestId('location')).toHaveTextContent(`fromDate=${NOW_DAY}`);
  });

  it('takes a fresh current-day snapshot when today is chosen after leaving the page open', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      vi.setSystemTime(new Date('2026-11-26T09:00:00+07:00'));
      vi.mocked(streamingApi.recordings).mockResolvedValue({
        data: [file(at('10:00', '2026-11-26'), at('10:10', '2026-11-26'))], from: '', to: '',
      });
      renderAt('?deviceId=1');
      await waitFor(() => expect(screen.getByRole('button', { name: 'ช่วงวันที่' })).toBeEnabled());
      act(() => { vi.advanceTimersByTime(3 * 3_600_000); });
      await chooseDay('2026-11-26');
      await readyList();
      expect(streamingApi.recordings).toHaveBeenCalledExactlyOnceWith({
        deviceId: '1', from: at('00:00', '2026-11-26'), to: at('12:00', '2026-11-26'),
      });
    } finally { vi.useRealTimers(); }
  });

  it('keeps playing the video of an earlier day when Bangkok midnight passes', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      vi.setSystemTime(new Date('2026-11-26T23:30:00+07:00'));
      vi.mocked(streamingApi.recordings).mockResolvedValue({
        data: [file(at('09:00', '2026-11-25'), at('09:10', '2026-11-25'))], from: '', to: '',
      });
      renderAt('?deviceId=1&date=2026-11-25');
      await readyList();
      fireEvent.click(fileButtons()[0]!);
      fireEvent.click(screen.getByRole('button', { name: 'ดูย้อนหลัง' }));
      const player = await screen.findByTestId('player');
      act(() => { vi.advanceTimersByTime(31 * 60_000); });
      expect(screen.getByTestId('player')).toBe(player);
      expect(streamingApi.recordings).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });

  it('loads the completed day at Bangkok midnight when its date remains explicitly selected', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      vi.setSystemTime(new Date('2026-11-26T23:30:00+07:00'));
      vi.mocked(streamingApi.recordings).mockResolvedValue({
        data: [file(at('23:20', '2026-11-26'), at('23:50', '2026-11-26'))], from: '', to: '',
      });
      renderAt('?deviceId=1&date=2026-11-26');
      await readyList();
      fireEvent.click(fileButtons()[0]!);
      fireEvent.click(screen.getByRole('button', { name: 'ดูย้อนหลัง' }));
      expect(await screen.findByTestId('player')).toHaveAttribute('data-end', at('23:30', '2026-11-26'));
      act(() => { vi.advanceTimersByTime(31 * 60_000); });
      await waitFor(() => expect(streamingApi.recordings).toHaveBeenCalledTimes(2));
      await readyList();
      expect(streamingApi.recordings).toHaveBeenLastCalledWith({
        deviceId: '1', from: at('00:00', '2026-11-26'), to: at('00:00', '2026-11-27'),
      });
      expect(screen.queryByTestId('player')).toBeNull();
      expect(fileRows()[0]).toHaveTextContent('23:50');
    } finally { vi.useRealTimers(); }
  });
});
