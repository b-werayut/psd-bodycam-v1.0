import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bangkokDateOf, shiftDay } from '@/features/tracking-history/historyRange';
import { apiError, renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { streamingApi, type RecordingFile, type WallDevice } from '../streaming/streaming.api';
import { workOrdersApi, type WorkOrderRow } from '../work-orders/workOrders.api';
import { EvidencePage } from './EvidencePage';

vi.mock('../streaming/components/StreamPlayer', () => ({
  StreamPlayer: ({
    device,
    playback,
  }: {
    device: { deviceCode: string };
    playback?: { startAt: string; endAt: string };
  }) => (
    <div data-testid="player" data-device={device.deviceCode} data-start={playback?.startAt} data-end={playback?.endAt} />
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
  id,
  deviceCode: code,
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

const fileButtons = () => within(screen.getByRole('list', { name: 'ช่วงวิดีโอที่บันทึกไว้' })).getAllByRole('button');
const watch = () => userEvent.click(screen.getByRole('button', { name: 'ดูย้อนหลัง' }));
const readyList = () => screen.findByRole('list', { name: 'ช่วงวิดีโอที่บันทึกไว้' });
const chooseDay = async (day: string) => {
  await userEvent.click(screen.getByRole('button', { name: 'ช่วงวันที่' }));
  const label = new Intl.DateTimeFormat('th-TH-u-ca-gregory', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    .format(new Date(`${day}T12:00:00`));
  const name = new RegExp(`^${label}`);
  const calendar = screen.getByRole('dialog', { name: 'ช่วงวันที่' });
  if (!within(calendar).queryByRole('button', { name })) {
    await userEvent.click(within(calendar).getByRole('button', { name: 'ไปเดือนก่อนหน้า' }));
  }
  await userEvent.click(within(calendar).getByRole('button', { name }));
  await userEvent.click(within(calendar).getByRole('button', { name: 'ใช้ช่วงวันที่' }));
};

describe('EvidencePage daily segments', () => {
  beforeEach(() => {
    signIn(['playback:view', 'devices:read', 'work-orders:read']);
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [], page: 1, pageSize: 100, total: 0 });
    vi.mocked(streamingApi.devices).mockResolvedValue([device('1', 'CAM-1'), device('2', 'CAM-2', { status: 4 })]);
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [file(at('00:30'), at('00:45'))], from: '', to: '' });
  });
  afterEach(() => { signOut(); vi.clearAllMocks(); });

  it('automatically loads the selected full day without a work-order filter', async () => {
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    expect(streamingApi.recordings).toHaveBeenCalledExactlyOnceWith({ deviceId: '1', from: at('00:00'), to: at('00:00', TODAY) });
    expect(screen.queryByRole('combobox', { name: 'ใบงานของกล้อง' })).toBeNull();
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
    expect(fileButtons()[0]).toHaveTextContent('00:30:00 – 00:45:00');
    expect(fileButtons()[1]).toHaveTextContent('00:30:00 – 00:45:00');
    await userEvent.click(fileButtons()[1]!);
    expect(screen.queryByTestId('player')).toBeNull();
    await watch();
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('00:30'));
  });

  it('requires a camera before loading recordings or work orders', async () => {
    renderAt();
    expect(await screen.findByText('เลือกกล้องและช่วงวันที่เพื่อดูรายการวิดีโอ')).toBeInTheDocument();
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
    await waitFor(() => expect(fileButtons()[0]).toHaveTextContent('WO-PART'));
    expect(fileButtons()[0]).toHaveTextContent('00:35:00 – 00:40:00');
    expect(fileButtons()[0]).toHaveTextContent('ตรวจพื้นที่');
    expect(fileButtons()[0]).toHaveTextContent('WO-OPEN');
    expect(fileButtons()[0]).toHaveTextContent('00:40:00 – 00:45:00');
    expect(fileButtons()[0]).not.toHaveTextContent('WO-BOUNDARY');
    expect(fileButtons()[0]).not.toHaveTextContent('WO-OTHER');
    await userEvent.click(fileButtons()[0]!);
    await watch();
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('00:30'));
    expect(screen.getByTestId('player')).toHaveAttribute('data-end', at('00:45'));
    expect(screen.getByRole('region', { name: 'ช่วงวิดีโอที่เลือก' })).toHaveTextContent('2 ใบงาน');
    expect(streamingApi.recordings).toHaveBeenCalledTimes(1);
  });

  it('marks outside work periods only after work orders are available', async () => {
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    await waitFor(() => expect(fileButtons()[0]).toHaveTextContent('นอกช่วงใบงาน'));
  });

  it('keeps recordings available without work-order permission and does not claim outside work periods', async () => {
    signIn(['playback:view', 'devices:read']);
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    expect(workOrdersApi.list).not.toHaveBeenCalled();
    expect(fileButtons()[0]).not.toHaveTextContent('นอกช่วงใบงาน');
    expect(screen.getByText('ไม่มีสิทธิ์ดูข้อมูลใบงาน')).toBeInTheDocument();
  });

  it('does not claim outside work periods while work orders are pending', async () => {
    vi.mocked(workOrdersApi.list).mockReturnValue(new Promise(() => {}));
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await readyList();
    expect(fileButtons()[0]).not.toHaveTextContent('นอกช่วงใบงาน');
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
    await waitFor(() => expect(fileButtons()[0]).toHaveTextContent('00:00:00 – 00:10:00'));
    await userEvent.click(fileButtons()[0]!);
    await watch();
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('00:00'));
    expect(screen.getByTestId('player')).toHaveAttribute('data-end', at('00:45'));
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
    expect(fileButtons()[0]).not.toHaveTextContent('นอกช่วงใบงาน');
    await userEvent.click(fileButtons()[0]!);
    await watch();
    const player = await screen.findByTestId('player');
    await userEvent.click(retry);
    await waitFor(() => expect(fileButtons()[0]).toHaveTextContent('WO-RETRY'));
    expect(screen.getByTestId('player')).toBe(player);
    expect(streamingApi.recordings).toHaveBeenCalledTimes(1);
  });

  it('takes a fresh current-day snapshot when the camera is selected after leaving the page open', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      vi.setSystemTime(new Date('2026-11-26T09:00:00+07:00'));
      vi.mocked(streamingApi.recordings).mockResolvedValue({
        data: [file(at('10:00', '2026-11-26'), at('10:10', '2026-11-26'))], from: '', to: '',
      });
      renderAt();
      const camera = screen.getByRole('combobox', { name: 'กล้อง' });
      await waitFor(() => expect(camera).toBeEnabled());
      act(() => { vi.advanceTimersByTime(3 * 3_600_000); });
      fireEvent.click(camera);
      fireEvent.click(await screen.findByRole('option', { name: /CAM-1/ }));
      await readyList();
      expect(streamingApi.recordings).toHaveBeenCalledExactlyOnceWith({
        deviceId: '1', from: at('00:00', '2026-11-26'), to: at('12:00', '2026-11-26'),
      });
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
      expect(fileButtons()[0]).toHaveTextContent('23:50');
    } finally { vi.useRealTimers(); }
  });

  it('moves the default day at Bangkok midnight without reloading', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      vi.setSystemTime(new Date('2026-11-26T16:59:40.000Z')); renderAt();
      const picker = screen.getByRole('button', { name: 'ช่วงวันที่' });
      expect(picker).toHaveTextContent('26 พ.ย. 2569');
      act(() => { vi.advanceTimersByTime(60_000); });
      expect(picker).toHaveTextContent('27 พ.ย. 2569');
    } finally { vi.useRealTimers(); }
  });
});
