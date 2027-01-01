import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiError, renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { dashboardApi, type DashboardOverview } from './dashboard.api';
import { DashboardPage } from './DashboardPage';

const live = vi.hoisted(() => ({ listeners: new Map<string, Set<() => void>>() }));
vi.mock('@/providers/RealtimeProvider', () => ({
  useRealtime: () => ({
    connected: true,
    subscribe: (event: string, listener: () => void) => {
      const set = live.listeners.get(event) ?? new Set();
      set.add(listener);
      live.listeners.set(event, set);
      return () => set.delete(listener);
    },
  }),
}));
vi.mock('./dashboard.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./dashboard.api')>();
  return { ...actual, dashboardApi: { overview: vi.fn() } };
});

const day = (n: number, usageSeconds: number, camerasUsed = 0) => ({
  date: new Date(Date.UTC(2026, 10, 25 + n)).toISOString().slice(0, 10),
  usageSeconds,
  camerasUsed,
  sessions: camerasUsed,
});

const overview = (over: Partial<DashboardOverview> = {}): DashboardOverview => ({
  generatedAt: '2026-12-01T03:42:05.000Z',
  cameras: { total: 5, online: 3, offline: 1, unknown: 1 },
  activeSessions: [
    {
      sessionId: '1',
      deviceId: '10',
      deviceCode: '1000027',
      deviceName: 'Bodytest',
      platformState: 'online',
      startedAt: '2026-12-01T01:00:00.000Z',
    },
  ],
  workOrders: { planned: 2, open: 1, closedToday: 3, cancelledToday: 4 },
  usage: {
    totalSessions: 6,
    days: [day(0, 3600, 1), day(1, 7200, 2), day(2, 0), day(3, 1800, 1), day(4, 0), day(5, 0), day(6, 36000, 3)],
    topCameras: [
      { deviceId: '10', deviceCode: '1000027', deviceName: 'Bodytest', usageSeconds: 51120, sessions: 9 },
    ],
  },
  ...over,
});

const emptyOverview = (): DashboardOverview =>
  overview({
    cameras: { total: 0, online: 0, offline: 0, unknown: 0 },
    activeSessions: [],
    workOrders: { planned: 0, open: 0, closedToday: 0, cancelledToday: 0 },
    usage: { days: [0, 1, 2, 3, 4, 5, 6].map((n) => day(n, 0)), topCameras: [], totalSessions: 0 },
  });

const ALL = ['dashboard:view', 'tracking:view', 'work-orders:read', 'streaming:view-live'];
const mockOverview = vi.mocked(dashboardApi.overview);
const renderPage = () => renderWithProviders(<MemoryRouter><DashboardPage /></MemoryRouter>);
const emit = (event: string) => live.listeners.get(event)?.forEach((l) => l());

beforeEach(() => {
  live.listeners.clear();
  mockOverview.mockReset();
  signIn(ALL);
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  signOut();
});

describe('DashboardPage', () => {
  it('is read-only even with tracking, work-order and live-stream permissions', async () => {
    mockOverview.mockResolvedValue(overview());
    renderPage();

    await screen.findByRole('region', { name: 'กำลังใช้งานตอนนี้ (1)' });
    expect(screen.getByText('แสดงภาพรวมสถานะกล้อง ใบงานวันนี้ และสถิติการใช้งานย้อนหลัง 7 วัน')).toBeInTheDocument();
    expect(screen.queryByText(/อัปเดตล่าสุด/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps loading and error states read-only and explains automatic recovery', async () => {
    mockOverview.mockRejectedValueOnce(apiError(500, { code: 'X' }));
    renderPage();

    expect(screen.getByRole('status', { name: 'กำลังโหลดแดชบอร์ด' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(await screen.findByText('โหลดแดชบอร์ดไม่สำเร็จ')).toBeInTheDocument();
    expect(screen.getByText('ระบบจะลองโหลดข้อมูลใหม่โดยอัตโนมัติ')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('renders camera counts, in-use rows with a ticking duration, work-order counts, 7 bars and top cameras from a mocked overview', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-01T03:00:05.000Z'));
    mockOverview.mockResolvedValue(overview());
    renderPage();

    const total = await screen.findByRole('group', { name: 'กล้องทั้งหมด' });
    expect(total).toHaveTextContent('5');
    expect(screen.getByRole('group', { name: 'ออนไลน์' })).toHaveTextContent('3');
    expect(screen.getByRole('group', { name: 'ออฟไลน์' })).toHaveTextContent('1');
    expect(screen.getByRole('group', { name: 'ไม่ทราบสถานะ' })).toHaveTextContent('1');
    expect(screen.getByRole('group', { name: 'กำลังใช้งาน' })).toHaveTextContent('1');

    const active = screen.getByRole('region', { name: 'กำลังใช้งานตอนนี้ (1)' });
    expect(within(active).getByText(/1000027/)).toBeInTheDocument();
    expect(within(active).getByText('2:00 ชม.')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(within(active).getByText('2:01 ชม.')).toBeInTheDocument();

    const wo = screen.getByRole('region', { name: 'ใบงานวันนี้' });
    expect(within(wo).getByText('รอเริ่ม').parentElement).toHaveTextContent('2');
    expect(within(wo).getByText('กำลังดำเนินการ').parentElement).toHaveTextContent('1');
    expect(within(wo).getByText('ปิดวันนี้').parentElement).toHaveTextContent('3');
    expect(within(wo).getByText('ยกเลิกวันนี้').parentElement).toHaveTextContent('4');

    const chart = screen.getByRole('region', { name: 'การใช้งาน 7 วันที่ผ่านมา' });
    expect(within(chart).getAllByRole('img')).toHaveLength(7);
    expect(within(chart).getByRole('img', { name: /10 ชม\. · 3 กล้อง/ })).toBeInTheDocument();

    const top = screen.getByRole('region', { name: 'กล้องที่ใช้งานมากสุด (7 วัน)' });
    expect(within(top).getByText(/1000027/)).toBeInTheDocument();
    expect(within(top).getByText('14 ชม. 12 นาที · 9 ครั้ง')).toBeInTheDocument();

    const summary = within(screen.getByLabelText('สรุปการใช้งานกล้อง 7 วัน'));
    expect(summary.getByText('13 ชม. 30 นาที')).toBeInTheDocument();
    expect(summary.getByText('1 ชม. 56 นาที')).toBeInTheDocument();
    expect(summary.getByText(/1 ธ.ค. · 10 ชม./)).toBeInTheDocument();
    expect(summary.getByText('6 ครั้ง')).toBeInTheDocument();
  });

  it('Review Focus 2: empty overview renders every panel\'s empty state ("ยังไม่มีกล้องที่กำลังใช้งาน" and zero bars)', async () => {
    mockOverview.mockResolvedValue(emptyOverview());
    renderPage();

    expect(await screen.findByText('ยังไม่มีกล้องที่กำลังใช้งาน')).toBeInTheDocument();
    const chart = screen.getByRole('region', { name: 'การใช้งาน 7 วันที่ผ่านมา' });
    const bars = within(chart).getAllByRole('img');
    expect(bars).toHaveLength(7);
    bars.forEach((bar) => expect(bar.getAttribute('aria-label')).toContain('0 นาที'));
    expect(screen.getByText('ยังไม่มีการใช้งานกล้องใน 7 วันที่ผ่านมา')).toBeInTheDocument();
    const summary = within(screen.getByLabelText('สรุปการใช้งานกล้อง 7 วัน'));
    expect(summary.getByText('—')).toBeInTheDocument();
    expect(summary.getByText('0 ครั้ง')).toBeInTheDocument();
  });

  it('automatically recovers from an initial loading error without a retry button', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    mockOverview.mockRejectedValueOnce(apiError(500, { code: 'X' }));
    renderPage();

    expect(screen.getByRole('status', { name: 'กำลังโหลดแดชบอร์ด' })).toBeInTheDocument();
    expect(await screen.findByText('โหลดแดชบอร์ดไม่สำเร็จ')).toBeInTheDocument();

    mockOverview.mockResolvedValueOnce(overview());
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(await screen.findByRole('group', { name: 'กล้องทั้งหมด' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows online and offline status without live actions even when streaming is permitted', async () => {
    const base = overview().activeSessions[0]!;
    mockOverview.mockResolvedValue(
      overview({
        activeSessions: [
          base,
          { ...base, sessionId: '2', deviceId: '11', deviceCode: '2000001', deviceName: null, platformState: 'offline' },
        ],
      }),
    );
    renderPage();

    const active = await screen.findByRole('region', { name: 'กำลังใช้งานตอนนี้ (2)' });
    const rows = within(active).getAllByRole('listitem');
    expect(within(rows[0]!).getByText('ออนไลน์')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('ออฟไลน์')).toBeInTheDocument();
    expect(within(active).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('remains read-only when the user only has dashboard permission', async () => {
    signIn(['dashboard:view']);
    mockOverview.mockResolvedValue(overview());
    renderPage();

    await screen.findByRole('group', { name: 'กล้องทั้งหมด' });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'ใบงานวันนี้' })).toHaveTextContent('รอเริ่ม');
  });

  it('updates displayed camera counts automatically every 60 seconds', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    mockOverview.mockResolvedValueOnce(overview());
    renderPage();
    expect(await screen.findByRole('group', { name: 'กล้องทั้งหมด' })).toHaveTextContent('5');

    mockOverview.mockResolvedValueOnce(overview({ cameras: { total: 6, online: 4, offline: 1, unknown: 1 } }));
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });

    await waitFor(() => expect(screen.getByRole('group', { name: 'กล้องทั้งหมด' })).toHaveTextContent('6'));
    expect(screen.getByRole('group', { name: 'ออนไลน์' })).toHaveTextContent('4');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('M6: a failed background refetch keeps the data and shows the stale warning', async () => {
    mockOverview.mockResolvedValueOnce(overview());
    renderPage();
    await screen.findByRole('group', { name: 'กล้องทั้งหมด' });
    expect(screen.queryByText('อัปเดตข้อมูลไม่สำเร็จ แสดงข้อมูลล่าสุดที่มี')).not.toBeInTheDocument();

    mockOverview.mockRejectedValueOnce(apiError(500, { code: 'X' }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() => { emit('workorder:changed'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    vi.useRealTimers();

    expect(await screen.findByText('อัปเดตข้อมูลไม่สำเร็จ แสดงข้อมูลล่าสุดที่มี')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'กล้องทั้งหมด' })).toHaveTextContent('5');
  });

  it('M7: bars are labelled with the full Buddhist-era date while the visible text stays short and is hidden from assistive tech', async () => {
    mockOverview.mockResolvedValue(overview());
    renderPage();

    const chart = await screen.findByRole('region', { name: 'การใช้งาน 7 วันที่ผ่านมา' });
    const first = within(chart).getAllByRole('img')[0]!;
    expect(first.getAttribute('aria-label')).toContain('2569');
    expect(first.getAttribute('data-tooltip')).toContain('2569');
    expect(chart.querySelectorAll('span[aria-hidden="true"]')).toHaveLength(14);
  });

  it('M8: with no active sessions no interval is created', async () => {
    const spy = vi.spyOn(globalThis, 'setInterval');
    mockOverview.mockResolvedValue(emptyOverview());
    renderPage();
    expect(await screen.findByText('ยังไม่มีกล้องที่กำลังใช้งาน')).toBeInTheDocument();
    expect(spy.mock.calls.filter(([, delay]) => delay === 1000)).toHaveLength(0);
    spy.mockRestore();
  });

  it('M8: the active list scrolls inside its panel, so many cameras in use never push the charts off a desktop screen', async () => {
    mockOverview.mockResolvedValue(overview());
    renderPage();

    const active = await screen.findByRole('region', { name: 'กำลังใช้งานตอนนี้ (1)' });
    const list = within(active).getByRole('list');
    expect(list).toHaveClass('max-h-72', 'md:max-h-none', 'md:basis-0', 'overflow-y-auto');
    expect(list).toHaveStyle({ '--sessions': '1' });
  });

  it('fills the height of the window from tablet width up, so no empty strip is left under the last panels', async () => {
    mockOverview.mockResolvedValue(emptyOverview());
    renderPage();

    const panels = (await screen.findByRole('region', { name: 'ใบงานวันนี้' })).parentElement;
    expect(panels).toHaveClass('grid', 'md:flex-1');
    expect(panels?.parentElement).toHaveClass('flex', 'flex-1', 'flex-col');
  });

  it('M10: English labels use singular for 1 camera and 1 session', async () => {
    window.localStorage.setItem('bodycam.language', 'en');
    try {
      mockOverview.mockResolvedValue(overview());
      renderPage();

      const chart = await screen.findByRole('region', { name: 'Usage over the last 7 days' });
      expect(screen.getByText(/An overview of camera status, today's work orders/)).toBeInTheDocument();
      expect(screen.queryByText(/Last updated/)).not.toBeInTheDocument();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      const labels = within(chart).getAllByRole('img').map((el) => el.getAttribute('aria-label') ?? '');
      expect(labels.some((l) => /· 1 camera$/.test(l))).toBe(true);
      expect(labels.some((l) => /· 2 cameras$/.test(l))).toBe(true);
      const top = screen.getByRole('region', { name: 'Most used cameras (7 days)' });
      expect(within(top).getByText(/· 9 sessions$/)).toBeInTheDocument();
    } finally {
      window.localStorage.removeItem('bodycam.language');
    }
  });

  it('I4: a session event while the tab is hidden does not refetch, and the refetch happens when the tab is visible again', async () => {
    mockOverview.mockResolvedValue(overview());
    renderPage();
    await screen.findByRole('group', { name: 'กล้องทั้งหมด' });
    expect(mockOverview).toHaveBeenCalledTimes(1);

    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() => { emit('session:closed'); });
    act(() => { vi.advanceTimersByTime(5_000); });
    vi.useRealTimers();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mockOverview).toHaveBeenCalledTimes(1);

    visibility.mockReturnValue('visible');
    act(() => { window.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(mockOverview).toHaveBeenCalledTimes(2));
    visibility.mockRestore();
  });

  it('refetches 2 s after session:closed (fake timers + mocked subscribe)', async () => {
    mockOverview.mockResolvedValue(overview());
    renderPage();
    await screen.findByRole('group', { name: 'กล้องทั้งหมด' });
    expect(mockOverview).toHaveBeenCalledTimes(1);

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() => { emit('session:closed'); });
    act(() => { vi.advanceTimersByTime(1_900); });
    expect(mockOverview).toHaveBeenCalledTimes(1);
    act(() => { emit('session:closed'); });
    act(() => { vi.advanceTimersByTime(1_900); });
    expect(mockOverview).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(4_200); });
    vi.useRealTimers();
    await waitFor(() => expect(mockOverview).toHaveBeenCalledTimes(2));
  });

});
