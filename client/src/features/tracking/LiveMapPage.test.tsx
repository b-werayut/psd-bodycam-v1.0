import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MapMarker } from '@/components/map/MarkerLayer';
import { renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { LiveMapPage } from './LiveMapPage';
import type { LiveDevice } from './liveMerge';

const map = vi.hoisted(() => ({
  fitBounds: vi.fn(), stop: vi.fn(), panBy: vi.fn(), getSize: () => ({ x: 728, y: 664 }),
  latLngToContainerPoint: () => ({ x: 100, y: 500 }),
}));

vi.mock('@/components/map/MapCanvas', () => ({
  MapCanvas: ({ children }: { children: ReactNode }) => <div data-testid="map">{children}</div>,
}));
vi.mock('@/components/map/MarkerLayer', () => ({
  MarkerLayer: ({ markers }: { markers: MapMarker[] }) => (
    <ul aria-label="markers">
      {markers.map((m) => (
        <li key={m.id}>
          <button type="button" onClick={m.onClick} data-html={String(m.icon.options.html)}>
            marker {m.title}
          </button>
        </li>
      ))}
    </ul>
  ),
}));
vi.mock('react-leaflet', async () => {
  const { forwardRef, useEffect, useRef } = await import('react');
  return {
    Popup: forwardRef<HTMLDivElement, { children: ReactNode; position: [number, number]; autoPan?: boolean; eventHandlers?: { remove?: () => void } }>(
      ({ children, position, autoPan, eventHandlers }, ref) => {
        void ref;
        const latest = useRef(eventHandlers);
        latest.current = eventHandlers;
        useEffect(() => () => latest.current?.remove?.(), []);
        return <div data-testid="camera-popup" data-position={JSON.stringify(position)} data-auto-pan={String(autoPan)}>{children}</div>;
      },
    ),
    useMapEvent: () => null,
    useMap: () => map,
  };
});
vi.mock('@/features/streaming/components/StreamPlayer', () => ({
  StreamPlayer: ({ device }: { device: { deviceCode: string } }) => <div data-testid="player">{device.deviceCode}</div>,
}));

const live = vi.hoisted(() => ({ devices: [] as LiveDevice[], isPending: false, isError: false, refetch: vi.fn() }));
vi.mock('./useLivePositions', () => ({
  useLivePositions: () => ({ ...live, fixActiveSeconds: 150 }),
}));

const ago = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();
const device = (id: string, extra: Partial<LiveDevice> = {}): LiveDevice => ({
  id,
  deviceCode: `SIM-000${id}`,
  name: `กล้องจำลอง ${id}`,
  lat: 13.75,
  lng: 100.5,
  speedKph: null,
  lastFixAt: ago(30),
  platformState: 'online',
  platformStatusFetchedAt: ago(5),
  live: false,
  ...extra,
});

function animateByDataState() {
  const computedStyle = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) =>
    Object.defineProperty(computedStyle(element, pseudo), 'animationName', {
      get: () => element.getAttribute('data-state') ?? 'none',
    }));
}

const renderPage = () =>
  renderWithProviders(
    <MemoryRouter>
      <LiveMapPage />
    </MemoryRouter>,
  );

async function receivePosition(id: string, extra: Partial<LiveDevice> = {}) {
  live.devices = live.devices.map((d) => (d.id === id ? device(id, extra) : d));
  await act(() => vi.advanceTimersByTimeAsync(15_000));
}

describe('LiveMapPage', () => {
  beforeEach(() => {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1280);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(800);
    vi.spyOn(HTMLButtonElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 400, 300, 72));
    map.fitBounds.mockClear();
    map.panBy.mockClear();
    live.isPending = false;
    live.isError = false;
    live.refetch.mockClear();
    live.devices = [
      device('1'),
      device('2', { platformState: 'offline', lat: null, lng: null, lastFixAt: null }),
      device('3', { lastFixAt: ago(600) }),
    ];
    signIn(['tracking:view', 'tracking:history', 'streaming:view-live']);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    signOut();
  });

  it('opens an offline camera without a position from its row', async () => {
    const user = userEvent.setup();
    renderPage();
    const card = within(screen.getByRole('list', { name: 'รายการกล้อง' })).getByRole('button', { name: 'ข้อมูลกล้อง SIM-0002' });
    expect(within(card).getByText('ออฟไลน์')).toBeInTheDocument();
    expect(screen.queryByText('กล้องออฟไลน์ ตำแหน่งอาจไม่เป็นปัจจุบัน')).not.toBeInTheDocument();
    await user.click(card);
    expect(card).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('dialog', { name: 'ข้อมูลกล้อง SIM-0002' })).toBeInTheDocument();
    expect(map.panBy).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(card).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens one floating card inside the mobile directory and clears it on close', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'รายการกล้อง' }));
    await user.click(screen.getByRole('button', { name: 'ข้อมูลกล้อง SIM-0002' }));
    const details = screen.getByRole('dialog', { name: 'ข้อมูลกล้อง SIM-0002' });
    expect(screen.getByRole('list', { name: 'รายการกล้อง' })).not.toContainElement(details);
    await user.click(within(details).getByRole('button', { name: 'ปิดรายละเอียดกล้อง' }));
    await user.click(screen.getByRole('button', { name: 'ปิดรายการกล้อง' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes the mobile directory to show the map when the chosen camera gets its first position', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPage();
    await user.click(screen.getByRole('button', { name: 'รายการกล้อง' }));
    await user.click(screen.getByRole('button', { name: 'ข้อมูลกล้อง SIM-0002' }));
    await receivePosition('2');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(screen.getByTestId('camera-popup')).getByText('รหัส SIM-0002')).toBeInTheDocument();
    expect(map.panBy).toHaveBeenCalledOnce();
  });

  it('keeps a reopened mobile directory open while the selected camera moves', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPage();
    await user.click(screen.getByRole('button', { name: 'marker SIM-0001' }));
    await user.click(screen.getByRole('button', { name: 'รายการกล้อง' }));
    await receivePosition('1', { lat: 13.8 });
    expect(screen.getByRole('button', { name: 'ปิดรายการกล้อง' })).toBeInTheDocument();
  });

  it('a card without a position keeps its own camera details while it fades out', async () => {
    animateByDataState();
    live.devices = ['2', '4'].map((id) => device(id, { lat: null, lng: null, lastFixAt: null }));
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'ข้อมูลกล้อง SIM-0002' }));
    await user.click(screen.getByRole('button', { name: 'ข้อมูลกล้อง SIM-0004' }));
    const fading = screen.getByRole('dialog', { name: 'ข้อมูลกล้อง SIM-0002' });
    expect(fading).toHaveAttribute('data-state', 'closed');
    expect(within(fading).getByText('รหัส SIM-0002')).toBeInTheDocument();
    const open = screen.getByRole('dialog', { name: 'ข้อมูลกล้อง SIM-0004' });
    expect(within(open).getByText('รหัส SIM-0004')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(open).toHaveAttribute('data-state', 'closed');
    expect(within(open).getByText('รหัส SIM-0004')).toBeInTheDocument();
  });

  it('keeps the camera list expanded and searches it without a collapse control', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(screen.getByRole('list', { name: 'รายการกล้อง' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'กล้องในระบบ' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /กล้องในระบบ/ })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('ค้นหากล้อง'), '0003');
    expect(within(screen.getByRole('list', { name: 'รายการกล้อง' })).getAllByRole('button', { name: /แสดง .* บนแผนที่/ })).toHaveLength(1);
  });

  it('names the page once and keeps the view switch and counted state filter in the camera rail', () => {
    renderPage();
    expect(screen.getAllByRole('heading', { level: 1 })).toEqual([screen.getByRole('heading', { name: 'แผนที่ติดตาม' })]);
    expect(screen.getByRole('region', { name: 'แผนที่ติดตาม' })).toBeInTheDocument();
    const rail = screen.getByRole('complementary', { name: 'รายการกล้อง' });
    expect(within(rail).getByText('แผนที่ติดตาม')).toHaveAttribute('aria-hidden', 'true');
    expect(within(rail).getByRole('navigation', { name: 'มุมมองแผนที่' })).toBeInTheDocument();
    expect(within(within(rail).getByRole('tablist', { name: 'สถานะ' })).getByRole('tab', { name: 'ทั้งหมด 3' })).toBeInTheDocument();
  });

  it('lists every camera and puts the ones with a position on the map (old fixes dimmed)', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'แผนที่ติดตาม' })).toBeInTheDocument();

    const markers = within(screen.getByRole('list', { name: 'markers' })).getAllByRole('button');
    expect(markers.map((m) => m.textContent)).toEqual(['marker SIM-0001', 'marker SIM-0003']);
    expect(markers[0].dataset.html).not.toContain('data-stale');
    expect(markers[1].dataset.html).toContain('data-stale');
    const list = screen.getByRole('list', { name: 'รายการกล้อง' });
    expect(within(list).getAllByRole('button')).toHaveLength(3);
  });

  it('filters the list by status and by search', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('tab', { name: /^ออฟไลน์/ }));
    const list = screen.getByRole('list', { name: 'รายการกล้อง' });
    expect(within(list).getAllByRole('button')).toHaveLength(1);
    expect(within(list).getByRole('button', { name: 'ข้อมูลกล้อง SIM-0002' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /^ทั้งหมด/ }));
    await user.type(screen.getByLabelText('ค้นหากล้อง'), '0003');
    expect(within(list).getAllByRole('button')).toHaveLength(1);
  });

  it('opens details above the selected marker inside the map, with no bottom overlay', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'แสดง SIM-0001 บนแผนที่' }));
    const card = screen.getByRole('region', { name: 'ข้อมูลกล้อง SIM-0001' });
    expect(within(card).getByText('GPS: ออนไลน์')).toBeInTheDocument();
    expect(within(screen.getByTestId('map')).getByTestId('camera-popup')).toHaveAttribute('data-position', '[13.75,100.5]');
    expect(screen.queryByRole('region', { name: 'SIM-0001' })).not.toBeInTheDocument();
    const href = within(card).getByRole('link', { name: /ดูเส้นทางวันนี้/ }).getAttribute('href') ?? '';
    expect(href).toMatch(/^\/tracking\?view=history&deviceId=1&from=.+&to=.+$/);
  });

  it('opens marker details without moving the map, including after focusing from the list', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(map.fitBounds).toHaveBeenCalledOnce();
    map.fitBounds.mockClear();

    await user.click(screen.getByRole('button', { name: 'marker SIM-0001' }));
    expect(screen.getByRole('region', { name: 'ข้อมูลกล้อง SIM-0001' })).toBeInTheDocument();
    expect(map.panBy).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'แสดง SIM-0001 บนแผนที่' }));
    expect(map.panBy).toHaveBeenCalledOnce();
    expect(map.panBy.mock.calls[0][0]).toEqual([-264, 2]);
    map.panBy.mockClear();

    await user.click(screen.getByRole('button', { name: 'marker SIM-0003' }));
    expect(screen.getByRole('region', { name: 'ข้อมูลกล้อง SIM-0003' })).toBeInTheDocument();
    expect(map.panBy).not.toHaveBeenCalled();
    expect(map.fitBounds).not.toHaveBeenCalled();
  });

  it('a click on a marker opens the same card; no history link without tracking:history', async () => {
    act(() => signIn(['tracking:view']));
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'marker SIM-0003' }));
    const card = screen.getByRole('region', { name: 'ข้อมูลกล้อง SIM-0003' });
    expect(screen.getByTestId('camera-popup')).toHaveAttribute('data-auto-pan', 'false');
    expect(within(card).queryByRole('link', { name: /ดูเส้นทางวันนี้/ })).not.toBeInTheDocument();
    expect(within(card).getByText(/10 นาทีที่แล้ว/)).toBeInTheDocument();
  });

  it('selecting another marker replaces the marker popup and closing them clears selection', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'แสดง SIM-0001 บนแผนที่' }));
    expect(screen.getByRole('region', { name: 'ข้อมูลกล้อง SIM-0001' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'marker SIM-0003' }));
    expect(screen.queryByRole('region', { name: 'ข้อมูลกล้อง SIM-0001' })).not.toBeInTheDocument();
    const card = screen.getByRole('region', { name: 'ข้อมูลกล้อง SIM-0003' });
    await user.click(within(card).getByRole('button', { name: 'ปิดรายละเอียดกล้อง' }));
    expect(screen.queryByRole('region', { name: 'ข้อมูลกล้อง SIM-0003' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'marker SIM-0003' }).dataset.html).not.toContain('data-selected');
  });

  it('filtering away the selected camera removes its marker popup', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'แสดง SIM-0001 บนแผนที่' }));
    await user.click(screen.getByRole('tab', { name: /^ออฟไลน์/ }));
    expect(screen.queryByRole('region', { name: 'ข้อมูลกล้อง SIM-0001' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'marker SIM-0001' })).not.toBeInTheDocument();
  });

  it('a marker dims once its fix gets old, even when no new data arrives (review #7)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      live.devices = [device('1', { lastFixAt: ago(30) })];
      renderPage();
      const marker = () => screen.getByRole('button', { name: 'marker SIM-0001' });
      expect(marker().dataset.html).not.toContain('data-stale');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(180_000);
      });
      expect(marker().dataset.html).toContain('data-stale');
    } finally {
      vi.useRealTimers();
    }
  });

  it('ดูภาพสด on a card opens the live dialog for that camera', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'แสดง SIM-0003 บนแผนที่' }));
    const card = screen.getByRole('region', { name: 'ข้อมูลกล้อง SIM-0003' });
    await user.click(within(card).getByRole('button', { name: 'ดูภาพสด' }));
    const dialog = await screen.findByRole('dialog', { name: /กล้องจำลอง 3/ });
    expect(within(dialog).getByTestId('player')).toHaveTextContent('SIM-0003');
    await user.click(within(dialog).getByRole('button', { name: 'ปิดจอ' }));
    expect(screen.queryByTestId('player')).not.toBeInTheDocument();
  });

  it('does not open a stream for an invalid device code', async () => {
    const user = userEvent.setup();
    const invalidCode = 'X'.repeat(101);
    live.devices = [device('3', { deviceCode: invalidCode })];
    renderPage();

    await user.click(screen.getByRole('button', { name: `แสดง ${invalidCode} บนแผนที่` }));
    const camera = screen.getByRole('region', { name: `ข้อมูลกล้อง ${invalidCode}` });
    await user.click(within(camera).getByRole('button', { name: 'ดูภาพสด' }));
    expect(screen.queryByTestId('player')).not.toBeInTheDocument();
  });

  it('an empty system says so', async () => {
    live.devices = [];
    renderPage();
    expect(screen.getByText('ยังไม่มีกล้องในระบบ')).toBeInTheDocument();
  });

  it('shows a loading state instead of an empty camera list while the snapshot loads', async () => {
    live.devices = [];
    live.isPending = true;
    renderPage();
    expect(screen.getByRole('status', { name: 'กำลังโหลดข้อมูล' })).toBeInTheDocument();
    expect(screen.queryByText('ยังไม่มีกล้องในระบบ')).not.toBeInTheDocument();
    expect(screen.getByLabelText('ค้นหากล้อง')).toBeDisabled();
    for (const tab of screen.getAllByRole('tab')) expect(tab).toBeDisabled();
  });

  it('keeps details open when the same camera is selected again, until explicitly closed', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'แสดง SIM-0001 บนแผนที่' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'ข้อมูลกล้อง SIM-0001' })).getByText('13.75000, 100.50000')).toBeInTheDocument();
    const selected = screen.getByRole('button', { name: 'แสดง SIM-0001 บนแผนที่' });
    expect(selected).toHaveAttribute('aria-pressed', 'true');
    await user.click(selected);
    expect(screen.getByRole('region', { name: 'ข้อมูลกล้อง SIM-0001' })).toBeInTheDocument();
    expect(selected).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'ปิดรายละเอียดกล้อง' }));
    expect(screen.queryByRole('region', { name: 'ข้อมูลกล้อง SIM-0001' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'marker SIM-0001' }).dataset.html).not.toContain('data-selected');
  });

  it('copies coordinates from marker popup without clearing the selected camera', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    renderPage();
    await user.click(screen.getByRole('button', { name: 'แสดง SIM-0001 บนแผนที่' }));
    const card = screen.getByRole('region', { name: 'ข้อมูลกล้อง SIM-0001' });
    await user.click(within(card).getByRole('button', { name: 'คัดลอกพิกัด' }));
    expect(writeText).toHaveBeenCalledWith('13.75000, 100.50000');
    expect(screen.getByRole('button', { name: 'marker SIM-0001' }).dataset.html).toContain('data-selected');
  });

  it('does not label an old GPS fix as online', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'แสดง SIM-0003 บนแผนที่' }));
    expect(within(screen.getByRole('region', { name: 'ข้อมูลกล้อง SIM-0003' })).getByText('GPS: ไม่ทราบสถานะ')).toBeInTheDocument();
  });

  it('can select a camera without coordinates and enforces live-view permissions', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'ข้อมูลกล้อง SIM-0002' }));
    const card = screen.getByRole('dialog', { name: 'ข้อมูลกล้อง SIM-0002' });
    expect(screen.getByRole('complementary', { name: 'รายการกล้อง' })).not.toContainElement(card);
    expect(screen.queryByTestId('camera-popup')).not.toBeInTheDocument();
    expect(within(card).getByText('GPS: ไม่มีพิกัด')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'คัดลอกพิกัด' })).not.toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'ดูภาพสด' })).toBeDisabled();
    act(() => signIn(['tracking:view']));
    expect(screen.queryByRole('button', { name: 'ดูภาพสด' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /ดูเส้นทางวันนี้/ })).not.toBeInTheDocument();
  });

  it('a failed snapshot shows an error with a retry', async () => {
    live.isError = true;
    const user = userEvent.setup();
    renderPage();
    expect(screen.getByText('โหลดตำแหน่งกล้องไม่สำเร็จ')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ลองใหม่' }));
    expect(live.refetch).toHaveBeenCalledOnce();
  });

  it('does not claim there are no cameras when the first load failed', async () => {
    live.devices = [];
    live.isError = true;
    const user = userEvent.setup();
    renderPage();
    const list = within(screen.getByRole('complementary', { name: 'รายการกล้อง' }));
    expect(list.queryByText('ยังไม่มีกล้องในระบบ')).not.toBeInTheDocument();
    expect(list.getByText('โหลดรายการกล้องไม่สำเร็จ')).toBeInTheDocument();
    expect(list.getAllByText('—')).toHaveLength(4);
    await user.click(list.getByRole('button', { name: 'ลองใหม่' }));
    expect(live.refetch).toHaveBeenCalledOnce();
  });

  it('watches an online camera that has no position from its details in the list', async () => {
    live.devices = [device('4', { lat: null, lng: null, lastFixAt: null })];
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'ข้อมูลกล้อง SIM-0004' }));
    const card = screen.getByRole('dialog', { name: 'ข้อมูลกล้อง SIM-0004' });
    await user.click(within(card).getByRole('button', { name: 'ดูภาพสด' }));
    const dialog = await screen.findByRole('dialog', { name: /กล้องจำลอง 4/ });
    expect(within(dialog).getByTestId('player')).toHaveTextContent('SIM-0004');
  });

  it('searches names too, skipping cameras that have none', async () => {
    live.devices = [device('1'), device('5', { name: null })];
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText('ค้นหากล้อง'), 'จำลอง');
    const list = screen.getByRole('list', { name: 'รายการกล้อง' });
    expect(within(list).getAllByRole('button', { name: /แสดง .* บนแผนที่/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['แสดง SIM-0001 บนแผนที่']);
  });

  it('the replaced popup closing late does not clear the newly selected camera', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'marker SIM-0001' }));
    await user.click(screen.getByRole('button', { name: 'marker SIM-0003' }));
    expect(screen.getByRole('region', { name: 'ข้อมูลกล้อง SIM-0003' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'marker SIM-0003' }).dataset.html).toContain('data-selected');
  });
});
