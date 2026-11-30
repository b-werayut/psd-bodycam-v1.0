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

const fileButtons = () => within(screen.getByRole('list', { name: 'ไฟล์วิดีโอที่บันทึกไว้' })).getAllByRole('button');
const selectedRange = () => screen.getByRole('region', { name: 'ช่วงวิดีโอที่เลือก' });
const chooseDay = async (day: string) => {
  await userEvent.click(screen.getByRole('button', { name: 'ช่วงวันและเวลา' }));
  const label = new Intl.DateTimeFormat('th-TH-u-ca-gregory', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    .format(new Date(`${day}T12:00:00`));
  const name = new RegExp(`^${label}`);
  const calendar = screen.getByRole('dialog', { name: 'ช่วงวันและเวลา' });
  if (!within(calendar).queryByRole('button', { name })) {
    await userEvent.click(within(calendar).getByRole('button', { name: 'ไปเดือนก่อนหน้า' }));
  }
  await userEvent.click(within(calendar).getByRole('button', { name }));
  await userEvent.click(within(calendar).getByRole('button', { name }));
  fireEvent.change(within(calendar).getByLabelText('เวลาเริ่มต้น'), { target: { value: '00:00:00' } });
  fireEvent.change(within(calendar).getByLabelText('เวลาสิ้นสุด'), { target: { value: '23:59:59' } });
  await userEvent.click(within(calendar).getByRole('button', { name: 'ใช้ช่วงเวลานี้' }));
};


const showAll = async () => {
  const button = screen.getByRole('button', { name: 'ดูทุกช่วงในเวลาที่เลือก' });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
};
const chooseWorkOrder = async (id: string) => {
  const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
  await waitFor(() => expect(picker).toBeEnabled());
  await userEvent.click(picker);
  await userEvent.click(await screen.findByRole('option', { name: new RegExp(`WO-${id}`) }));
};
const readyList = () => screen.findByRole('list', { name: 'ไฟล์วิดีโอที่บันทึกไว้' });
const rangeSearch = (from: string, to: string) => `?deviceId=1&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

describe('EvidencePage', () => {
  beforeEach(() => {
    signIn(['playback:view', 'devices:read', 'work-orders:read']);
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [], page: 1, pageSize: 100, total: 0 });
    vi.mocked(streamingApi.devices).mockResolvedValue([
      device('1', 'CAM-1'), device('2', 'CAM-2', { status: 4 }),
    ]);
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [file(at('00:30'), at('00:45'))], from: '', to: '' });
  });
  afterEach(() => {
    signOut();
    vi.clearAllMocks();
  });

  it('waits for a work order or the explicit all-segments action before searching recordings', async () => {
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'ใบงานของกล้อง' })).toBeEnabled());
    expect(streamingApi.recordings).not.toHaveBeenCalled();
    expect(screen.getByText('เลือกใบงาน หรือดูทุกช่วงในเวลาที่เลือก')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'ไฟล์วิดีโอที่บันทึกไว้' })).toBeNull();
    await showAll();
    await readyList();
    expect(streamingApi.recordings).toHaveBeenCalledTimes(1);
    await userEvent.click(fileButtons()[0]!);
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('00:30'));
  });

  it('requires a camera before loading work orders or all segments', async () => {
    renderAt();
    expect(screen.getByRole('button', { name: 'ดูทุกช่วงในเวลาที่เลือก' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'ใบงานของกล้อง' })).toBeDisabled();
    expect(workOrdersApi.list).not.toHaveBeenCalled();
    expect(streamingApi.recordings).not.toHaveBeenCalled();
  });

  it('filters work orders by the camera and multi-day picker window, then searches only their intersection', async () => {
    const previous = shiftDay(NOW_DAY, -1);
    const from = at('09:10', previous);
    const to = at('10:20');
    vi.mocked(workOrdersApi.list).mockResolvedValue({
      data: [
        workOrder('INSIDE', at('08:00', previous), at('09:20', previous)),
        workOrder('OUTSIDE', at('11:00'), at('11:30')),
        workOrder('OTHER', at('09:15', previous), at('09:20', previous), '2'),
      ], page: 1, pageSize: 100, total: 3,
    });
    vi.mocked(streamingApi.recordings).mockResolvedValue({
      data: [file(at('09:00', previous), at('09:30', previous)), file(at('10:10'), at('10:30'))], from, to,
    });
    renderAt(rangeSearch(from, to));
    const picker = screen.getByRole('combobox', { name: 'ใบงานของกล้อง' });
    await waitFor(() => expect(picker).toBeEnabled());
    await userEvent.click(picker);
    expect(screen.queryByRole('option', { name: /WO-OUTSIDE/ })).toBeNull();
    expect(screen.queryByRole('option', { name: /WO-OTHER/ })).toBeNull();
    await userEvent.click(screen.getByRole('option', { name: /WO-INSIDE/ }));
    await readyList();
    expect(streamingApi.recordings).toHaveBeenCalledWith({ deviceId: '1', from, to: at('09:20', previous) });
    expect(fileButtons()).toHaveLength(1);
    expect(fileButtons()[0]).toHaveTextContent('09:10');
    expect(fileButtons()[0]).toHaveTextContent('09:20');
    await userEvent.click(fileButtons()[0]!);
    const player = await screen.findByTestId('player');
    expect(player).toHaveAttribute('data-start', from);
    expect(player).toHaveAttribute('data-end', at('09:20', previous));
    expect(selectedRange()).toHaveTextContent('10:00');
  });

  it('shows all picker segments including unlinked files and clears the work-order choice and playback', async () => {
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [workOrder('015', at('00:35'), at('00:40'))], page: 1, pageSize: 100, total: 1 });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await chooseWorkOrder('015');
    await readyList();
    await userEvent.click(fileButtons()[0]!);
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('00:35'));
    await showAll();
    await readyList();
    expect(screen.getByRole('combobox', { name: 'ใบงานของกล้อง' })).toHaveValue('');
    expect(screen.getByRole('button', { name: 'ดูทุกช่วงในเวลาที่เลือก' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('player')).toBeNull();
    expect(within(await readyList()).getByText('ไม่ผูกใบงาน')).toBeInTheDocument();
    expect(streamingApi.recordings).toHaveBeenLastCalledWith({ deviceId: '1', from: at('00:00'), to: at('00:00', TODAY) });
    await userEvent.click(fileButtons()[0]!);
    const current = await screen.findByTestId('player');
    await showAll();
    expect(screen.getByTestId('player')).toBe(current);
    expect(streamingApi.recordings).toHaveBeenCalledTimes(2);
  });

  it('can show all segments when no work orders match', async () => {
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await showAll();
    expect(await readyList()).toBeInTheDocument();
    expect(workOrdersApi.list).toHaveBeenCalledWith({ deviceId: '1', page: 1, pageSize: 100 });
  });

  it('can show all segments without permission to read work orders', async () => {
    signIn(['playback:view', 'devices:read']);
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await showAll();
    await readyList();
    expect(screen.getByRole('combobox', { name: 'ใบงานของกล้อง' })).toBeDisabled();
    expect(workOrdersApi.list).not.toHaveBeenCalled();
  });

  it('plays each selected segment immediately and remounts when another segment is clicked', async () => {
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [file(at('00:30'), at('00:45')), file(at('01:00'), at('01:10'))], from: '', to: '' });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await showAll(); await readyList();
    await userEvent.click(fileButtons()[0]!);
    const first = await screen.findByTestId('player');
    expect(first).toHaveAttribute('data-end', at('00:45'));
    await userEvent.click(fileButtons()[1]!);
    const next = screen.getByTestId('player');
    expect(next).not.toBe(first);
    expect(next).toHaveAttribute('data-start', at('01:00'));
    expect(fileButtons()[0]).toHaveAttribute('aria-pressed', 'false');
    expect(fileButtons()[1]).toHaveAttribute('aria-pressed', 'true');
    expect(streamingApi.recordings).toHaveBeenCalledTimes(1);
  });

  it('replays the same segment when its row is clicked again', async () => {
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await showAll(); await readyList();
    await userEvent.click(fileButtons()[0]!);
    const first = await screen.findByTestId('player');
    await userEvent.click(fileButtons()[0]!);
    expect(screen.getByTestId('player')).not.toBe(first);
    expect(first).not.toBeInTheDocument();
  });

  it('plays a timeline segment with the keyboard and highlights its list row', async () => {
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await showAll(); await readyList();
    const timeline = screen.getByRole('group', { name: 'ช่วงไฟล์บนแถบเวลา' });
    const interval = within(timeline).getByRole('button', { name: /00:30/ });
    interval.focus(); await userEvent.keyboard('{Enter}');
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('00:30'));
    expect(interval).toHaveAttribute('aria-pressed', 'true');
    expect(fileButtons()[0]).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps a 36-hour picker segment playable with its exact start and end', async () => {
    const previous = shiftDay(NOW_DAY, -1);
    const from = at('06:00', previous), to = at('18:00');
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [file(at('00:00', previous), at('23:00'))], from, to });
    renderAt(rangeSearch(from, to));
    await showAll(); await readyList();
    expect(fileButtons()).toHaveLength(1);
    expect(fileButtons()[0]).toHaveTextContent('36:00:00');
    await userEvent.click(fileButtons()[0]!);
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', from);
    expect(screen.getByTestId('player')).toHaveAttribute('data-end', to);
  });

  it('clips recordings crossing midnight to the picker window', async () => {
    const previous = shiftDay(NOW_DAY, -1);
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [file(at('23:30', previous), at('00:20'))], from: '', to: '' });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await showAll(); await readyList();
    expect(fileButtons()[0]).toHaveTextContent('00:00–00:20');
    await userEvent.click(fileButtons()[0]!);
    expect(await screen.findByTestId('player')).toHaveAttribute('data-start', at('00:00'));
    expect(screen.getByTestId('player')).toHaveAttribute('data-end', at('00:20'));
  });

  it('shows the real work-order number supplied with a recording in all mode', async () => {
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [file(at('00:30'), at('00:45'), { workOrder: { id: '9', workOrderNo: 'WO-LINKED' } })], from: '', to: '' });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await showAll();
    expect(within(await readyList()).getByText('WO-LINKED')).toBeInTheDocument();
  });

  it('clears playback and waits for a new scope when the picker range changes', async () => {
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await showAll(); await readyList();
    await userEvent.click(fileButtons()[0]!);
    const first = await screen.findByTestId('player');
    const previous = shiftDay(NOW_DAY, -1);
    await chooseDay(previous);
    expect(first).not.toBeInTheDocument();
    expect(screen.getByText('เลือกใบงาน หรือดูทุกช่วงในเวลาที่เลือก')).toBeInTheDocument();
    expect(streamingApi.recordings).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('location')).toHaveTextContent(`from=${encodeURIComponent(at('00:00', previous))}`);
    await showAll();
    await waitFor(() => expect(streamingApi.recordings).toHaveBeenCalledTimes(2));
    expect(streamingApi.recordings).toHaveBeenLastCalledWith({ deviceId: '1', from: at('00:00', previous), to: new Date(`${previous}T23:59:59+07:00`).toISOString() });
  });

  it('clears playback and the work-order filter when the camera changes, including retired cameras', async () => {
    vi.mocked(workOrdersApi.list).mockResolvedValue({ data: [workOrder('015', at('00:30'), at('00:45'))], page: 1, pageSize: 100, total: 1 });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    await chooseWorkOrder('015'); await readyList();
    await userEvent.click(fileButtons()[0]!);
    const first = await screen.findByTestId('player');
    await userEvent.click(screen.getByRole('combobox', { name: 'กล้อง' }));
    await userEvent.click(screen.getByRole('option', { name: /CAM-2/ }));
    await waitFor(() => expect(workOrdersApi.list).toHaveBeenCalledWith({ deviceId: '2', page: 1, pageSize: 100 }));
    expect(first).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'ใบงานของกล้อง' })).toHaveValue('');
    expect(streamingApi.recordings).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('location')).toHaveTextContent('deviceId=2');
  });

  it('shows an empty state when no recordings overlap the selected range', async () => {
    vi.mocked(streamingApi.recordings).mockResolvedValue({ data: [], from: '', to: '' });
    renderAt(`?deviceId=1&date=${NOW_DAY}`); await showAll();
    expect(await screen.findByText('ไม่พบวิดีโอของกล้องนี้ในช่วงเวลาที่เลือก')).toBeInTheDocument();
    expect(screen.queryByTestId('player')).toBeNull();
  });

  it('retries a failed recording search for the same active range', async () => {
    vi.mocked(streamingApi.recordings).mockRejectedValueOnce(apiError(502, { code: 'RECORDING_SEARCH_FAILED', message: 'ค้นไม่สำเร็จ' }))
      .mockResolvedValueOnce({ data: [file(at('00:30'), at('00:45'))], from: '', to: '' });
    renderAt(`?deviceId=1&date=${NOW_DAY}`); await showAll();
    await userEvent.click(await screen.findByRole('button', { name: 'ลองอีกครั้ง' }));
    await readyList();
    expect(streamingApi.recordings).toHaveBeenCalledTimes(2);
  });

  it('can show recordings when work-order loading fails and retries jobs independently', async () => {
    vi.mocked(workOrdersApi.list).mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce({ data: [], page: 1, pageSize: 100, total: 0 });
    renderAt(`?deviceId=1&date=${NOW_DAY}`);
    const retry = await screen.findByRole('button', { name: 'ลองโหลดใบงานอีกครั้ง' });
    await showAll(); await readyList();
    await userEvent.click(retry);
    await waitFor(() => expect(workOrdersApi.list).toHaveBeenCalledTimes(2));
    expect(streamingApi.recordings).toHaveBeenCalledTimes(1);
  });

  it('disables dates outside the 30-day Bangkok window and shows the Buddhist calendar year', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-26T12:00:00+07:00'));
    try {
      renderAt();
      await userEvent.click(screen.getByRole('button', { name: 'ช่วงวันและเวลา' }));
      const calendar = screen.getByRole('dialog', { name: 'ช่วงวันและเวลา' });
      expect(calendar).toHaveTextContent('พฤศจิกายน 2569');
      expect(within(calendar).getByRole('button', { name: /ที่ 26 พฤศจิกายน 2026/ })).toBeEnabled();
      expect(within(calendar).getByRole('button', { name: /ที่ 27 พฤศจิกายน 2026/ })).toBeDisabled();
      await userEvent.click(within(calendar).getByRole('button', { name: 'ไปเดือนก่อนหน้า' }));
      expect(within(calendar).getByRole('button', { name: /ที่ 28 ตุลาคม 2026/ })).toBeEnabled();
      expect(within(calendar).getByRole('button', { name: /ที่ 27 ตุลาคม 2026/ })).toBeDisabled();
    } finally { vi.useRealTimers(); }
  });

  it('moves the default picker window past midnight without a reload', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      vi.setSystemTime(new Date('2026-11-26T16:59:40.000Z')); renderAt();
      const picker = screen.getByRole('button', { name: 'ช่วงวันและเวลา' });
      expect(picker).toHaveTextContent('26 พ.ย. 00:00');
      act(() => { vi.advanceTimersByTime(60_000); });
      expect(picker).toHaveTextContent('27 พ.ย. 00:00');
    } finally { vi.useRealTimers(); }
  });
});
