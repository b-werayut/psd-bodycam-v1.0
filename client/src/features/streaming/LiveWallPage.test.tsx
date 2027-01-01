import { useEffect } from 'react';
import { deviceCodeSchema, deviceIdSchema } from '@/lib/deviceIdentity';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { parse } from 'postcss';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TalkSession, TalkState } from '@/features/talk/useTalkSession';
import { talkApi } from '@/features/talk/talk.api';
import { renderWithProviders, signIn } from '@/test/renderPage';
import { LiveWallPage } from './LiveWallPage';
import { streamingApi, type WallDevice } from './streaming.api';
import { WALL_CAMERA_MIME } from './components/LiveWallCameraList';
import liveWallCss from './components/live-wall.css?raw';

vi.mock('./streaming.api', async (original) => ({
  ...await original<typeof import('./streaming.api')>(),
  streamingApi: { devices: vi.fn(), mySessions: vi.fn() },
}));
const realtime = vi.hoisted(() => {
  const listeners = new Map<string, () => void>();
  return {
    listeners,
    connected: true,
    subscribe: (event: string, listener: () => void) => {
      listeners.set(event, listener);
      return () => listeners.delete(event);
    },
  };
});
vi.mock('@/providers/RealtimeProvider', () => ({ useRealtime: () => realtime }));
const wallPlayer = vi.hoisted(() => ({ silent: new Set<string>(), sessions: new Map<string, unknown>() }));
vi.mock('./components/StreamPlayer', () => ({
  StreamPlayer: ({ device, onSessionChange, forceMuted }: { device: { deviceCode: string }; onSessionChange?: (session: unknown) => void; forceMuted?: boolean }) => {
    useEffect(() => {
      if (wallPlayer.silent.has(device.deviceCode)) return;
      const session = wallPlayer.sessions.get(device.deviceCode) ?? { sessionToken: `tok-${device.deviceCode}`, protocol: 1, device: { id: device.deviceCode, deviceCode: device.deviceCode, deviceName: null }, channel: 1, playbackUrl: '/x', idleTimeoutSeconds: 300 };
      wallPlayer.sessions.set(device.deviceCode, session);
      onSessionChange?.(session);
    }, [device.deviceCode, onSessionChange, forceMuted]);
    return <><output>Playing {device.deviceCode}</output><video muted /></>;
  },
}));
vi.mock('@/features/talk/talkRules', async (original) => ({ ...await original<typeof import('@/features/talk/talkRules')>(), browserSupportsTalk: () => true }));
const talk = vi.hoisted(() => ({ stateByToken: new Map<string, string>(), lastToken: null as string | null, start: vi.fn(), hangUp: vi.fn(), mute: vi.fn() }));
vi.mock('@/features/talk/useTalkSession', async (original) => ({
  ...await original<typeof import('@/features/talk/useTalkSession')>(),
  useTalkSession: (token: string | null): TalkSession => {
    talk.lastToken = token;
    return {
      state: ((token && talk.stateByToken.get(token)) || 'idle') as TalkState,
      notice: null, elapsedSeconds: 0, maxSeconds: null, muted: false, micLevel: 0, readLevel: () => 0,
      start: talk.start, hangUp: talk.hangUp, toggleMute: talk.mute, stop: talk.hangUp,
    };
  },
}));
const camera = (id: string, platformState: WallDevice['platformState'] = 'online'): WallDevice => ({
  id: deviceIdSchema.parse(id), deviceCode: deviceCodeSchema.parse(`CAM-${id}`), name: `Camera ${id}`, platformState, status: 1, streamingEnabled: true,
});
const renderWall = (search = '') => renderWithProviders(<MemoryRouter initialEntries={[`/live-wall${search}`]}><LiveWallPage /></MemoryRouter>);
beforeEach(() => {
  wallPlayer.silent.clear();
  wallPlayer.sessions.clear();
  talk.stateByToken.clear();
  talk.lastToken = null;
  vi.clearAllMocks();
  realtime.listeners.clear();
  vi.spyOn(talkApi, 'occupancy').mockResolvedValue([]);
  signIn(['streaming:talk']);
  window.localStorage.setItem('bodycam.language', 'th');
  vi.mocked(streamingApi.devices).mockResolvedValue([camera('1'), camera('2'), camera('3', 'offline')]);
  vi.mocked(streamingApi.mySessions).mockResolvedValue({ data: [], limit: 16 });
});

describe('LiveWallPage', () => {
  it('reopens the camera list for a chosen slot without changing the stream or filters', async () => {
    const user = userEvent.setup();
    renderWall('?c=CAM-1&c=&c=&c=');
    const player = await screen.findByText('Playing CAM-1');
    await user.type(screen.getByRole('searchbox'), 'CAM-2');
    await user.click(screen.getByRole('button', { name: 'ซ่อนรายชื่อกล้อง' }));
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'แสดงรายชื่อกล้อง' })).toHaveAttribute('aria-expanded', 'false');
    await user.click(screen.getByRole('button', { name: 'เลือกกล้องสำหรับจอ 4' }));
    const search = screen.getByRole('searchbox');
    await waitFor(() => expect(search).toHaveFocus());
    expect(search).toHaveValue('CAM-2');
    await user.click(screen.getByRole('button', { name: /Camera 2.*CAM-2/ }));
    const fourth = screen.getByRole('region', { name: 'จอ 4 · Camera 2' });
    expect(within(fourth).getByText('Playing CAM-2')).toBeInTheDocument();
    expect(screen.getByText('Playing CAM-1')).toBe(player);
  });

  it('shows a distinct connectivity badge while an offline camera stays unavailable', async () => {
    renderWall();
    const row = await screen.findByRole('button', { name: /Camera 3.*CAM-3/ });
    expect(within(row).getByText('ออฟไลน์')).toBeInTheDocument();
    expect(within(row).getByText('CAM-3 · Bodycam')).toBeInTheDocument();
    expect(within(row).getByText('เลือกได้เมื่อกล้องกลับมาออนไลน์')).toBeInTheDocument();
    expect(row).toBeDisabled();
    expect(row).toHaveAttribute('draggable', 'false');
  });

  it('filters cameras by connectivity and search without closing an assigned screen', async () => {
    const user = userEvent.setup();
    renderWall();
    await user.click(await screen.findByRole('button', { name: /Camera 1.*CAM-1/ }));
    await screen.findByText('Playing CAM-1');
    await user.click(screen.getByRole('tab', { name: 'ออฟไลน์' }));
    expect(screen.getByRole('button', { name: /Camera 3.*CAM-3/ })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Camera 2.*CAM-2/ })).not.toBeInTheDocument();
    expect(screen.getByText('Playing CAM-1')).toBeInTheDocument();
    expect(screen.getByText('ออนไลน์ 2 จาก 3')).toBeInTheDocument();
    await user.type(screen.getByRole('searchbox'), 'CAM-2');
    expect(screen.getByText('ไม่พบกล้องที่ตรงกับตัวกรอง')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ล้างตัวกรอง' }));
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.getByRole('tab', { name: 'ทั้งหมด' })).toHaveAttribute('data-state', 'active');
    expect(screen.getByRole('button', { name: /Camera 2.*CAM-2/ })).toBeInTheDocument();
  });

  it('lets operators show only online or unknown cameras', async () => {
    vi.mocked(streamingApi.devices).mockResolvedValue([camera('1'), camera('2', 'offline'), camera('3', 'unknown')]);
    const user = userEvent.setup();
    renderWall();
    await screen.findByRole('button', { name: /Camera 1.*CAM-1/ });
    await user.click(screen.getByRole('tab', { name: 'ออนไลน์' }));
    expect(screen.getByRole('button', { name: /Camera 1.*CAM-1/ })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Camera 2.*CAM-2/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'ไม่ทราบ' }));
    expect(screen.getByRole('button', { name: /Camera 3.*CAM-3/ })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Camera 1.*CAM-1/ })).not.toBeInTheDocument();
  });

  it('places cameras in successive slots, selects an existing camera and closes every player', async () => {
    vi.mocked(streamingApi.mySessions).mockResolvedValue({
      data: [{ sessionToken: 'other-page', deviceId: '1', status: 2, channel: 1, protocol: 1,
        requestedAt: '2026-12-17T00:00:00Z', startedAt: '2026-12-17T00:00:00Z',
        lastAccessAt: null, endedAt: null, durationSeconds: null, endReason: null,
        errorMessage: null, sessionType: 1 }],
      limit: 16,
    });
    const user = userEvent.setup();
    renderWall();
    await screen.findByRole('button', { name: /Camera 1.*CAM-1/ });
    expect(screen.getByText('เปิดดูอยู่ 0 จาก 6 จอ')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /Camera 1.*CAM-1/ }));
    expect(await screen.findByText('Playing CAM-1')).toBeInTheDocument();
    expect(screen.getByText('เปิดดูอยู่ 1 จาก 6 จอ')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Camera 2.*CAM-2/ }));
    expect(await screen.findByText('Playing CAM-2')).toBeInTheDocument();
    expect(screen.getByText('เปิดดูอยู่ 2 จาก 6 จอ')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Camera 1.*CAM-1/ }));
    expect(screen.getAllByText('Playing CAM-1')).toHaveLength(1);
    const first = screen.getByRole('region', { name: 'จอ 1 · Camera 1' });
    expect(first).toHaveAttribute('data-selected', 'true');
    expect(screen.getByRole('button', { name: /Camera 3.*CAM-3/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'ปิดภาพจอ 1' }));
    expect(screen.getByText('เปิดดูอยู่ 1 จาก 6 จอ')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ปิดทุกจอ' }));
    await waitFor(() => expect(screen.queryByText(/Playing CAM-/)).not.toBeInTheDocument());
    expect(screen.getByText('เปิดดูอยู่ 0 จาก 6 จอ')).toBeInTheDocument();
  });
  it('keeps assigned cameras when expanding the grid and swaps cameras on drop', async () => {
    const user = userEvent.setup();
    renderWall('?c=CAM-1&c=CAM-2&c=&c=');
    await screen.findByText('Playing CAM-1');
    expect(screen.getByText('เปิดดูอยู่ 2 จาก 4 จอ')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'แบ่ง 9 จอ' }));
    expect(screen.getByText('เปิดดูอยู่ 2 จาก 9 จอ')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'จอภาพสด' })).toHaveAttribute('data-columns', '3');
    const second = screen.getByRole('region', { name: 'จอ 2 · Camera 2' });
    fireEvent.drop(second, { dataTransfer: { getData: (mime: string) => mime === WALL_CAMERA_MIME ? 'CAM-1' : '', types: [WALL_CAMERA_MIME] } });
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'จอ 2 · Camera 1' })).getByText('Playing CAM-1')).toBeInTheDocument());
    expect(within(screen.getByRole('region', { name: 'จอ 1 · Camera 2' })).getByText('Playing CAM-2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'แบ่ง 4 จอ' }));
    expect(screen.getByText('เปิดดูอยู่ 2 จาก 4 จอ')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'แบ่ง 1 จอ' }));
    expect(screen.getByText('เปิดดูอยู่ 1 จาก 1 จอ')).toBeInTheDocument();
  });
  it('marks the layout in use as a raised segment, like the other segmented controls', async () => {
    renderWall('?c=CAM-1&c=&c=&c=');
    await screen.findByText('Playing CAM-1');
    expect(screen.getByRole('button', { name: 'แบ่ง 4 จอ', pressed: true })).toHaveClass('bg-card', 'text-ink', 'shadow-sm', 'dark:bg-surface-pressed');
    expect(screen.getByRole('button', { name: 'แบ่ง 6 จอ', pressed: false })).not.toHaveClass('bg-card');
  });
  it('lets the browser follow the screens in the order shown, not in the order of the page', async () => {
    renderWall('?c=CAM-2&c=CAM-1');
    await screen.findByText('Playing CAM-1');
    expect(screen.getByRole('group', { name: 'จอภาพสด' })).toHaveClass('[reading-flow:grid-rows]');
  });
  it('blocks a layout beyond the quota and lets the camera list be searched', async () => {
    vi.mocked(streamingApi.mySessions).mockResolvedValue({ data: [], limit: 6 });
    const user = userEvent.setup();
    renderWall();
    await waitFor(() => expect(screen.getByRole('button', { name: 'แบ่ง 9 จอ' })).toBeDisabled());
    await user.type(screen.getByRole('searchbox', { name: 'ค้นหาชื่อหรือรหัสกล้อง' }), 'CAM-2');
    expect(screen.queryByRole('button', { name: /Camera 1/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Camera 2/ })).toBeInTheDocument();
  });
});

describe('LiveWallPage — camera windows', () => {
  const button = (scope: HTMLElement, name: string) => within(scope).getByRole('button', { name });
  const viewport = (scope: HTMLElement) => scope.querySelector<HTMLElement>('[data-slot="wall-viewport"]')!;
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  const pointer = (target: Element, type: string, clientX = 0, clientY = 0, button = 0) =>
    fireEvent(target, new MouseEvent(type, { bubbles: true, button, clientX, clientY }));

  it('drags a playing picture to another camera, then to a blank screen without replacing either player', async () => {
    renderWall('?c=CAM-1&c=CAM-2&c=&c=');
    const first = await screen.findByText('Playing CAM-1');
    const second = screen.getByText('Playing CAM-2');
    const region = (slot: number, camera: number) => screen.getByRole('region', { name: `จอ ${slot} · Camera ${camera}` });
    const dataTransfer = { types: [WALL_CAMERA_MIME], setData: vi.fn(), getData: () => 'CAM-1', effectAllowed: '' };
    fireEvent.dragStart(viewport(region(1, 1)), { dataTransfer });
    expect(dataTransfer.setData).toHaveBeenCalledWith(WALL_CAMERA_MIME, 'CAM-1');
    expect(dataTransfer.effectAllowed).toBe('move');
    fireEvent.drop(region(2, 2), { dataTransfer });
    expect(region(2, 1)).toContainElement(first);
    expect(region(1, 2)).toContainElement(second);
    fireEvent.click(button(region(2, 1), 'ซูมเข้า'));
    expect(viewport(region(2, 1))).toHaveAttribute('draggable', 'false');
    fireEvent.dragStart(button(region(2, 1), 'จอ 2 · Camera 1'), { dataTransfer });
    expect(dataTransfer.setData).toHaveBeenCalledTimes(2);
    fireEvent.drop(screen.getByRole('region', { name: 'จอ 4' }), { dataTransfer });
    expect(region(4, 1)).toContainElement(first);
    expect(button(region(4, 1), 'รีเซ็ตการซูม')).toHaveTextContent('1.5×');
    expect(button(region(1, 2), 'รีเซ็ตการซูม')).toHaveTextContent('1×');
  });

  it('zooms, expands on double click, restores on Escape and docks without stopping playback', async () => {
    renderWall('?c=CAM-1&c=CAM-2&c=&c=');
    const player = await screen.findByText('Playing CAM-1');
    const first = screen.getByRole('region', { name: 'จอ 1 · Camera 1' });
    const second = screen.getByText('Playing CAM-2');
    const area = viewport(first);
    const level = button(first, 'รีเซ็ตการซูม');
    fireEvent.wheel(area, { deltaY: -40, ctrlKey: true });
    expect(level).toHaveTextContent('1×');
    fireEvent.wheel(area, { deltaY: -40 });
    expect(level).toHaveTextContent('1.5×');
    fireEvent.wheel(area, { deltaY: 40 });
    expect(level).toHaveTextContent('1×');
    fireEvent.click(button(first, 'ซูมเข้า'));
    fireEvent.click(button(first, 'ซูมออก'));
    expect(level).toHaveTextContent('1×');
    fireEvent.click(button(first, 'ซูมเข้า'));
    fireEvent.doubleClick(area);
    expect(second).not.toBeVisible();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(second).not.toBeVisible();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(second).toBeVisible();
    fireEvent.click(button(first, 'เปิดเป็นหน้าต่างลอย'));
    expect(first).toHaveAttribute('data-floating', 'true');
    fireEvent.click(button(first, 'ขยายภาพ'));
    fireEvent.click(button(first, 'กลับไปดูหลายจอ'));
    expect(first).toHaveAttribute('data-floating', 'true');
    fireEvent.click(button(first, 'กลับเข้าตาราง'));
    expect(first).not.toHaveAttribute('data-floating');
    expect(level).toHaveTextContent('1.5×');
    fireEvent.click(level);
    expect(level).toHaveTextContent('1×');
    expect(first).toContainElement(player);
    fireEvent.click(button(first, 'ขยายภาพ'));
    fireEvent.click(button(first, 'ปิดภาพจอ 1'));
    expect(second).toBeVisible();
  });

  it('pans only while zoomed and clamps floating windows against resized grid edges', async () => {
    const observers = new Map<Element, () => void>();
    vi.stubGlobal('ResizeObserver', class {
      constructor(private resize: () => void) {}
      observe(el: Element) { observers.set(el, this.resize); }
      disconnect() {}
    });
    renderWall('?c=CAM-1&c=&c=&c=');
    const player = await screen.findByText('Playing CAM-1');
    const first = screen.getByRole('region', { name: 'จอ 1 · Camera 1' });
    const grid = screen.getByRole('group', { name: 'จอภาพสด' });
    const area = viewport(first);
    const video = first.querySelector('video')!;
    Object.defineProperties(video, { videoWidth: { value: 640 }, videoHeight: { value: 360 } });
    act(() => observers.get(area)!());
    vi.spyOn(area, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 225));
    act(() => observers.get(area)!());
    pointer(area, 'pointerdown');
    pointer(area, 'pointermove', 10, 10);
    fireEvent.click(button(first, 'ซูมเข้า'));
    pointer(area, 'pointerdown', 0, 0, 2);
    pointer(area, 'pointerdown');
    pointer(area, 'pointermove', 15, 20);
    expect(player.parentElement?.style.transform).toContain('translate(15px, 20px)');
    pointer(area, 'pointerup');
    pointer(area, 'pointercancel');
    pointer(area, 'lostpointercapture');
    fireEvent.click(button(first, 'เปิดเสียงกล้อง'));
    expect(video.muted).toBe(false);
    fireEvent.volumeChange(video);
    fireEvent.click(button(first, 'ปิดเสียงกล้อง'));
    expect(video.muted).toBe(true);

    const bounds = vi.spyOn(grid, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 900, 600));
    fireEvent.click(button(first, 'เปิดเป็นหน้าต่างลอย'));
    const title = button(first, 'จอ 1 · Camera 1');
    pointer(title, 'pointerdown', 0, 0, 2);
    pointer(title, 'pointermove');
    pointer(title, 'pointerdown');
    pointer(title, 'pointerdown', 40, 40);
    const missingGrid = vi.spyOn(first, 'closest').mockReturnValueOnce(null);
    pointer(title, 'pointermove', 300, 200);
    expect(first).toHaveStyle({ left: '24px', top: '40px' });
    missingGrid.mockRestore();
    pointer(title, 'pointermove', 100, 80);
    pointer(title, 'pointerup');
    expect(first).toHaveStyle({ left: '124px', top: '120px' });
    const grip = within(first).getByTitle('ลากเพื่อปรับขนาด');
    pointer(grip, 'pointerdown');
    pointer(grip, 'pointermove', 60, 300);
    expect(first).toHaveStyle({ width: '400px', height: '480px' });
    pointer(grip, 'pointercancel');
    pointer(grip, 'lostpointercapture');
    bounds.mockReturnValue(new DOMRect());
    act(() => observers.get(grid)!());
    expect(first).toHaveStyle({ width: '400px' });
    bounds.mockReturnValue(new DOMRect(0, 0, 320, 200));
    act(() => observers.get(grid)!());
    expect(first).toHaveStyle({ width: '320px', height: '200px', left: '0px', top: '0px' });
  });

  it('takes the pointer on the whole resize corner and never selects page text when a drag misses it', async () => {
    renderWall('?c=CAM-1&c=&c=&c=');
    await screen.findByText('Playing CAM-1');
    const first = screen.getByRole('region', { name: 'จอ 1 · Camera 1' });
    fireEvent.click(button(first, 'เปิดเป็นหน้าต่างลอย'));
    const grip = within(first).getByTitle('ลากเพื่อปรับขนาด');
    expect(getComputedStyle(grip).cursor).toBe('nwse-resize');
    expect(getComputedStyle(grip).clipPath).toBe('');
    expect(getComputedStyle(screen.getByRole('group', { name: 'จอภาพสด' })).userSelect).toBe('none');
  });

  it('moves the label left in the slot to the side that the floating window does not cover', async () => {
    renderWall('?c=CAM-1&c=&c=&c=');
    await screen.findByText('Playing CAM-1');
    const first = screen.getByRole('region', { name: 'จอ 1 · Camera 1' });
    const home = () => screen.getByRole('button', { name: 'จอ 1 · Camera 1 กลับเข้าตาราง' });
    vi.spyOn(screen.getByRole('group', { name: 'จอภาพสด' }), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 900, 600));
    const slot = vi.spyOn(first, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 220, 150));
    fireEvent.click(button(first, 'เปิดเป็นหน้าต่างลอย'));
    expect(home()).toHaveAttribute('data-label', 'top');
    fireEvent.click(home());
    expect(first).not.toHaveAttribute('data-floating');
    slot.mockReturnValue(new DOMRect(660, 450, 220, 150));
    fireEvent.click(button(first, 'เปิดเป็นหน้าต่างลอย'));
    expect(home()).toHaveAttribute('data-label', 'bottom');
  });

  it('lets small touch screens leave out spare tools but always keeps the zoom reset while zoomed', async () => {
    renderWall('?c=CAM-1&c=&c=&c=');
    await screen.findByText('Playing CAM-1');
    const first = screen.getByRole('region', { name: 'จอ 1 · Camera 1' });
    const spare = () => within(first).getAllByRole('button').filter((item) => item.classList.contains('wall-spare')).map((item) => item.getAttribute('aria-label'));
    expect(spare()).toEqual(['ซูมออก', 'รีเซ็ตการซูม', 'ซูมเข้า', 'เปิดหน้าต่างแยกเพื่อลากไปอีกจอ']);
    fireEvent.click(button(first, 'ซูมเข้า'));
    expect(spare()).toEqual(['ซูมออก', 'ซูมเข้า', 'เปิดหน้าต่างแยกเพื่อลากไปอีกจอ']);
  });

  it('gives the resize corner its own pressed style so touch browsers do not hand the finger to the next button', () => {
    const selectors: string[] = [];
    parse(liveWallCss).walkRules((rule) => { selectors.push(...rule.selectors); });
    expect(selectors).toEqual(expect.arrayContaining(['.wall-resize:hover', '.wall-resize:active']));
  });

  it('keeps the original player and zoom when closing, docking or clearing the pop-up', async () => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const child = frame.contentWindow!;
    const close = vi.spyOn(child, 'close').mockImplementation(() => undefined);
    const focus = vi.spyOn(child, 'focus').mockImplementation(() => undefined);
    vi.spyOn(window, 'open').mockReturnValue(child);
    const doc = child.document;
    const request = vi.fn().mockRejectedValue(new Error('denied'));
    const exit = vi.fn().mockRejectedValue(new Error('denied'));
    doc.documentElement.requestFullscreen = request;
    doc.exitFullscreen = exit;
    const { unmount } = renderWall('?c=CAM-1');
    try {
      const player = await screen.findByText('Playing CAM-1');
      Object.assign(screen.getByRole('region', { name: 'จอ 1 · Camera 1' }).querySelector('video')!, {
        captureStream: () => ({ getVideoTracks: () => [{}], getTracks: () => [] }),
      });
      const pop = () => fireEvent.click(screen.getByRole('button', { name: /เปิดหน้าต่างแยก/ }));
      pop();
      expect(doc.title).toBe('จอ 1 · Camera 1');
      fireEvent.click(screen.getByRole('button', { name: 'ไปที่หน้าต่างแยก' }));
      expect(focus).toHaveBeenCalledOnce();
      fireEvent.click(button(doc.body, 'ซูมเข้า'));
      fireEvent.click(button(doc.body, 'แสดงเต็มจอ'));
      expect(request).toHaveBeenCalledOnce();
      Object.defineProperty(doc, 'fullscreenElement', { value: doc.documentElement });
      fireEvent.doubleClick(viewport(doc.body));
      expect(exit).toHaveBeenCalledOnce();
      fireEvent.click(button(doc.body, 'กลับเข้าตาราง'));
      expect(close).toHaveBeenCalledOnce();
      expect(screen.getByRole('button', { name: 'รีเซ็ตการซูม' })).toHaveTextContent('1.5×');
      pop();
      fireEvent(child, new Event('pagehide'));
      expect(screen.getByText('Playing CAM-1')).toBe(player);
      pop();
      fireEvent(window, new Event('pagehide'));
      expect(close).toHaveBeenCalledTimes(3);
      fireEvent.click(screen.getByRole('button', { name: 'ปิดทุกจอ' }));
      expect(close).toHaveBeenCalledTimes(4);
    } finally {
      unmount();
      frame.remove();
    }
  });

  it('leaves the picture in place when a pop-up is blocked', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    renderWall('?c=CAM-1');
    const player = await screen.findByText('Playing CAM-1');
    fireEvent.click(screen.getByRole('button', { name: /เปิดหน้าต่างแยก/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('อนุญาตป๊อปอัป');
    fireEvent.click(button(screen.getByRole('alert'), 'ปิด'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(player).toBeVisible();
  });
});

describe('LiveWallPage — talk through the camera', () => {
  const talkPanel = () => document.querySelector<HTMLElement>('[data-slot="live-wall-talk"]')!;
  const tile = (n: number) => screen.getByRole('region', { name: new RegExp(`^จอ ${n}(?![0-9])`) });
  const selectButton = (n: number) => within(tile(n)).getByRole('button', { name: new RegExp(`^จอ ${n}(?![0-9])`) });

  it('rechecks an occupied camera immediately when the realtime connection recovers', async () => {
    realtime.connected = false;
    try {
      vi.mocked(talkApi.occupancy).mockResolvedValueOnce([
        { deviceCode: deviceCodeSchema.parse('CAM-1'), speakerName: 'สมชาย ใจดี', connecting: false },
      ]);
      renderWall('?c=CAM-1&c=');
      await screen.findByText('สมชาย ใจดี กำลังคุยอยู่');
      realtime.connected = true;
      fireEvent.click(selectButton(2));
      await waitFor(() => expect(screen.getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' })).toBeEnabled());
      expect(screen.queryByText(/สมชาย/)).toBeNull();
    } finally {
      realtime.connected = true;
    }
  });

  it('locks only the occupied camera, follows the speaker through swaps, and unlocks on hangup', async () => {
    const code = deviceCodeSchema.parse('CAM-2');
    const call = { deviceCode: code, speakerName: 'สมชาย ใจดี', connecting: true };
    vi.mocked(talkApi.occupancy).mockResolvedValue([call]);
    renderWall('?c=CAM-1&c=CAM-2&c=&c=');
    const mic = (n: number) => within(tile(n)).getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' });
    await screen.findByText('สมชาย ใจดี กำลังเชื่อมต่อเสียง');
    expect(mic(1)).toBeEnabled();
    expect(mic(2)).toBeDisabled();
    fireEvent.click(mic(2));
    expect(talk.start).not.toHaveBeenCalled();
    vi.mocked(talkApi.occupancy).mockResolvedValue([{ ...call, connecting: false }]);
    act(() => realtime.listeners.get('talk:changed')!());
    await screen.findByText('สมชาย ใจดี กำลังคุยอยู่');
    fireEvent.drop(tile(1), { dataTransfer: { getData: () => code, types: [WALL_CAMERA_MIME] } });
    expect(mic(1)).toBeDisabled();
    expect(mic(1)).toHaveAccessibleDescription('สมชาย ใจดี กำลังคุยอยู่');
    expect(mic(2)).toBeEnabled();
    vi.mocked(talkApi.occupancy).mockResolvedValue([]);
    act(() => realtime.listeners.get('talk:changed')!());
    await waitFor(() => expect(mic(1)).toBeEnabled());
    expect(screen.queryByText(/สมชาย/)).toBeNull();
    fireEvent.click(mic(1));
    expect(talk.start).toHaveBeenCalledWith('tok-CAM-2');
  });

  it('binds the microphone to the clicked video even when another slot is selected', async () => {
    renderWall('?c=CAM-1&c=CAM-2&c=');
    await screen.findByText('Playing CAM-2');
    expect(screen.getAllByRole('button', { name: 'เริ่มพูดไปที่กล้อง' })).toHaveLength(2);
    expect(within(tile(3)).queryByRole('button', { name: 'เริ่มพูดไปที่กล้อง' })).toBeNull();
    expect(tile(1)).toHaveAttribute('data-selected', 'true');
    await waitFor(() => expect(within(tile(2)).getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' })).toBeEnabled());
    fireEvent.click(within(tile(2)).getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' }));
    expect(talk.start).toHaveBeenCalledExactlyOnceWith('tok-CAM-2');
    expect(talk.lastToken).toBe('tok-CAM-2');
  });

  it('keeps the camera list free of microphone controls', async () => {
    renderWall('?c=CAM-1&c=');
    await screen.findByText('Playing CAM-1');
    expect(screen.getByRole('complementary')).not.toContainElement(talkPanel());
    fireEvent.click(selectButton(2));
    expect(tile(1)).toContainElement(talkPanel());
  });

  it('hides the talk panel without streaming:talk while tiles still render', async () => {
    signIn([]);
    renderWall('?c=CAM-1&c=');
    await screen.findByText('Playing CAM-1');
    expect(talkPanel()).toBeNull();
    expect(talkApi.occupancy).not.toHaveBeenCalled();
    expect(tile(1)).toBeInTheDocument();
  });

  it('keeps the call on its original tile when the selection moves during a call', async () => {
    talk.stateByToken.set('tok-CAM-1', 'active');
    renderWall('?c=CAM-1&c=CAM-2');
    await screen.findByText('Playing CAM-1');
    await waitFor(() => expect(within(tile(1)).getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' })).toBeEnabled());
    fireEvent.click(within(tile(1)).getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' }));
    await within(tile(1)).findByText('กำลังคุย');
    vi.mocked(talkApi.occupancy).mockResolvedValue([
      { deviceCode: deviceCodeSchema.parse('CAM-1'), speakerName: 'ผู้ใช้งานปัจจุบัน', connecting: false },
    ]);
    await act(async () => realtime.listeners.get('talk:changed')!());
    fireEvent.click(selectButton(2));
    await screen.findByText('Playing CAM-2');
    await waitFor(() => expect(talk.lastToken).toBe('tok-CAM-1'));
    expect(within(tile(2)).getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' })).toBeDisabled();
    expect(within(tile(1)).getByText('กำลังคุย')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ซ่อนรายชื่อกล้อง' }));
    fireEvent.click(within(tile(1)).getByRole('button', { name: 'ปิดไมโครโฟน' }));
    expect(talk.mute).toHaveBeenCalledOnce();
    fireEvent.click(within(tile(1)).getByRole('button', { name: 'จบการสนทนา' }));
    expect(talk.hangUp).toHaveBeenCalledOnce();
    expect(talk.lastToken).toBe('tok-CAM-1');
  });

  it('hands null to the hook when the talking tile is closed', async () => {
    talk.stateByToken.set('tok-CAM-1', 'active');
    vi.mocked(streamingApi.devices).mockResolvedValue([{ ...camera('1'), name: null }]);
    renderWall('?c=CAM-1&c=');
    const mic = await screen.findByRole('button', { name: 'เริ่มพูดไปที่กล้อง' });
    await waitFor(() => expect(mic).toBeEnabled());
    fireEvent.click(mic);
    await within(tile(1)).findByText('กำลังคุย');
    expect(screen.getByText('จอ 1 · CAM-1')).toBeVisible();
    fireEvent.click(within(tile(1)).getByRole('button', { name: 'ปิดภาพจอ 1' }));
    await waitFor(() => expect(talk.lastToken).toBeNull());
  });
});

describe('LiveWallPage — edge cases', () => {
  const tile = (n: number) => screen.getByRole('region', { name: new RegExp(`^จอ ${n}(?![0-9])`) });

  it('keeps the selection on a single full screen after placing a camera', async () => {
    const user = userEvent.setup();
    renderWall('?c=');
    await user.click(await screen.findByRole('button', { name: /Camera 1.*CAM-1/ }));
    expect(await within(tile(1)).findByText('Playing CAM-1')).toBeInTheDocument();
    expect(tile(1)).toHaveAttribute('data-selected', 'true');
  });

  it('ignores a drop of a camera that cannot play', async () => {
    renderWall('?c=CAM-1&c=');
    await screen.findByText('Playing CAM-1');
    fireEvent.drop(tile(2), { dataTransfer: { getData: () => 'CAM-3', types: [WALL_CAMERA_MIME] } });
    fireEvent.drop(tile(2), { dataTransfer: { getData: () => 'CAM-404', types: [WALL_CAMERA_MIME] } });
    expect(tile(2)).not.toHaveAttribute('data-selected');
    expect(within(tile(2)).getByText('ยังไม่ได้เลือกกล้อง')).toBeInTheDocument();
  });

  it('clears a screen whose player never reported a session', async () => {
    wallPlayer.silent.add('CAM-1');
    renderWall('?c=CAM-1&c=');
    await screen.findByText('Playing CAM-1');
    expect(screen.getByText('เปิดดูอยู่ 0 จาก 2 จอ')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'เริ่มพูดไปที่กล้อง' })).toBeNull();
    fireEvent.click(within(tile(1)).getByRole('button', { name: 'ปิดภาพจอ 1' }));
    await waitFor(() => expect(screen.queryByText('Playing CAM-1')).not.toBeInTheDocument());
    expect(talk.lastToken).toBeNull();
  });

  it('shows the device and session load errors', async () => {
    vi.mocked(streamingApi.devices).mockRejectedValue(new Error('down'));
    vi.mocked(streamingApi.mySessions).mockRejectedValue(new Error('down'));
    renderWall();
    expect(await screen.findByText('โหลดรายชื่อกล้องไม่สำเร็จ')).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThanOrEqual(2));
    expect(screen.getByText('เปิดดูอยู่ 0 จาก 6 จอ')).toBeInTheDocument();
    const calls = vi.mocked(streamingApi.devices).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
    await waitFor(() => expect(vi.mocked(streamingApi.devices).mock.calls.length).toBe(calls + 1));
  });

  it('warns when the grid has more screens than the quota and shows the grid size when no limit is sent', async () => {
    vi.mocked(streamingApi.mySessions).mockResolvedValue({ data: [], limit: 4 });
    const { unmount } = renderWall();
    expect(await screen.findByText(/บัญชีของคุณเปิดดูพร้อมกันได้ 4 จอ/)).toBeInTheDocument();
    unmount();
    vi.mocked(streamingApi.mySessions).mockResolvedValue({ data: [] } as unknown as { data: []; limit: number });
    renderWall();
    await waitFor(() => expect(screen.queryByText('—')).not.toBeInTheDocument());
    expect(screen.getByText('เปิดดูอยู่ 0 จาก 6 จอ')).toBeInTheDocument();
    expect(screen.queryByText(/บัญชีของคุณเปิดดูพร้อมกันได้/)).toBeNull();
  });
});

describe('LiveWallPage — small screen', () => {
  const tile = (n: number) => screen.getByRole('region', { name: new RegExp(`^จอ ${n}(?![0-9])`) });
  const heading = (n: number) => within(tile(n)).getByRole('button', { name: new RegExp(`^จอ ${n}(?![0-9])`) });
  const list = () => screen.queryByRole('searchbox');
  const openList = () => fireEvent.click(screen.getByRole('button', { name: 'แสดงรายชื่อกล้อง' }));
  const cameraRow = (id: string) => within(list()!.closest<HTMLElement>('[tabindex="-1"]')!)
    .getByRole('button', { name: new RegExp(`Camera ${id}.*CAM-${id}`) });
  const nextFrame = () => act(() => new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); }));
  const screenWidth = (small: boolean) => {
    const base = window.matchMedia('');
    const query = Object.assign(new EventTarget(), { ...base, matches: small }, {
      addEventListener: EventTarget.prototype.addEventListener,
      removeEventListener: EventTarget.prototype.removeEventListener,
      dispatchEvent: EventTarget.prototype.dispatchEvent,
    });
    vi.spyOn(window, 'matchMedia').mockImplementation((media) => media === '(max-width: 1023px)' ? query : { ...base, media });
    return (next: boolean) => act(() => { query.matches = next; query.dispatchEvent(new Event('change')); });
  };
  const scrollIntoView = vi.fn();
  beforeEach(() => {
    scrollIntoView.mockClear();
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, writable: true, value: scrollIntoView });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('opens the list over the wall for a screen and returns focus to that screen after picking', async () => {
    screenWidth(true);
    renderWall('?c=CAM-1&c=');
    await screen.findByText('Playing CAM-1');
    expect(list()).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'เลือกกล้องสำหรับจอ 2' }));
    await waitFor(() => expect(list()!.closest('[tabindex="-1"]')).toHaveFocus());
    expect(screen.getByRole('group', { name: 'จอภาพสด' }).parentElement).toHaveClass('invisible');

    fireEvent.click(cameraRow('2'));
    expect(list()).toBeNull();
    expect(await within(tile(2)).findByText('Playing CAM-2')).toBeInTheDocument();
    await waitFor(() => expect(heading(2)).toHaveFocus());
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });
    expect(scrollIntoView.mock.contexts[0]).toContainElement(tile(2));
  });

  it('goes to the screen that already shows the picked camera', async () => {
    screenWidth(true);
    renderWall('?c=CAM-1&c=CAM-2');
    await screen.findByText('Playing CAM-2');
    openList();
    fireEvent.click(cameraRow('2'));
    await waitFor(() => expect(heading(2)).toHaveFocus());
    expect(tile(2)).toHaveAttribute('data-selected', 'true');
    expect(screen.getAllByText('Playing CAM-2')).toHaveLength(1);
  });

  it('does nothing after picking when the page is left before the next frame', async () => {
    screenWidth(true);
    const { unmount } = renderWall('?c=CAM-1&c=');
    await screen.findByText('Playing CAM-1');
    openList();
    fireEvent.click(cameraRow('1'));
    unmount();
    await nextFrame();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('closes the list with Escape only while it covers the wall', async () => {
    const resize = screenWidth(true);
    renderWall('?c=CAM-1&c=');
    await screen.findByText('Playing CAM-1');
    openList();
    fireEvent.keyDown(list()!, { key: 'Tab' });
    expect(list()).toBeInTheDocument();
    fireEvent.keyDown(list()!, { key: 'Escape' });
    expect(list()).toBeNull();
    expect(screen.getByRole('button', { name: 'แสดงรายชื่อกล้อง' })).toHaveFocus();

    resize(false);
    fireEvent.keyDown(list()!, { key: 'Escape' });
    expect(list()).toBeInTheDocument();
  });

  it('slides the list beside the wall but covers and uncovers the wall at once on a small screen', async () => {
    const resize = screenWidth(false);
    renderWall('?c=CAM-1&c=');
    await screen.findByText('Playing CAM-1');
    const panel = list()!.closest<HTMLElement>('[tabindex="-1"]')!;
    const talkButton = within(tile(1)).getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' });
    expect(panel).toHaveClass('lg:w-[288px]');
    expect(panel).not.toHaveClass('invisible');

    fireEvent.click(screen.getByRole('button', { name: 'ซ่อนรายชื่อกล้อง' }));
    expect(list()).toBeNull();
    expect(panel).toHaveClass('invisible', 'lg:w-0');
    expect(panel).not.toHaveAttribute('hidden');
    expect(panel.firstElementChild).toHaveClass('lg:w-[288px]');
    expect(panel).not.toContainElement(talkButton);
    expect(talkButton).toBeVisible();

    openList();
    expect(list()).toBeInTheDocument();
    expect(panel).not.toHaveClass('invisible');

    resize(true);
    expect(panel).toHaveAttribute('hidden');
  });

  it('hides the list when the window becomes narrow and shows it again when it widens', async () => {
    const resize = screenWidth(false);
    renderWall('?c=CAM-1&c=');
    await screen.findByText('Playing CAM-1');
    expect(list()).toBeInTheDocument();
    resize(true);
    expect(list()).toBeNull();
    resize(false);
    expect(list()).toBeInTheDocument();
  });

  it('keeps talk on the live camera while the list is hidden', async () => {
    screenWidth(true);
    renderWall('?c=CAM-1&c=');
    await screen.findByText('Playing CAM-1');
    const button = await screen.findByRole('button', { name: 'เริ่มพูดไปที่กล้อง' });
    fireEvent.click(heading(2));
    expect(tile(1)).toContainElement(button);
    expect(button).toBeVisible();
  });
});

describe('LiveWallPage — fullscreen', () => {
  const restore: Array<() => void> = [];
  const define = (target: object, key: string, value: unknown) => {
    const own = Object.getOwnPropertyDescriptor(target, key);
    Object.defineProperty(target, key, { configurable: true, writable: true, value });
    restore.push(() => {
      if (own) Object.defineProperty(target, key, own);
      else Reflect.deleteProperty(target, key);
    });
  };
  afterEach(() => {
    restore.splice(0).reverse().forEach((undo) => undo());
  });

  it('hides the fullscreen button when the browser cannot go fullscreen', async () => {
    define(document, 'fullscreenEnabled', false);
    renderWall();
    await screen.findByRole('button', { name: /Camera 1.*CAM-1/ });
    expect(screen.queryByRole('button', { name: 'แสดงเต็มจอ' })).toBeNull();
  });

  it('enters and leaves fullscreen and follows fullscreenchange', async () => {
    define(document, 'fullscreenEnabled', true);
    define(document, 'fullscreenElement', null);
    const requestFullscreen = vi.fn().mockRejectedValue(new Error('denied'));
    define(HTMLElement.prototype, 'requestFullscreen', requestFullscreen);
    const exitFullscreen = vi.fn().mockRejectedValue(new Error('not active'));
    define(document, 'exitFullscreen', exitFullscreen);
    renderWall();
    const wall = screen.getByRole('region', { name: 'ภาพสดหลายจอ' });

    fireEvent.click(screen.getByRole('button', { name: 'แสดงเต็มจอ' }));
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(requestFullscreen.mock.contexts[0]).toBe(wall);

    define(document, 'fullscreenElement', wall);
    fireEvent(document, new Event('fullscreenchange'));
    fireEvent.click(await screen.findByRole('button', { name: 'ออกจากเต็มจอ' }));
    expect(exitFullscreen).toHaveBeenCalledTimes(1);

    define(document, 'fullscreenElement', null);
    fireEvent(document, new Event('fullscreenchange'));
    expect(await screen.findByRole('button', { name: 'แสดงเต็มจอ' })).toBeInTheDocument();
  });

  it('does nothing when the wall cannot request fullscreen', async () => {
    define(document, 'fullscreenEnabled', true);
    define(document, 'fullscreenElement', null);
    define(HTMLElement.prototype, 'requestFullscreen', undefined);
    renderWall();
    fireEvent.click(screen.getByRole('button', { name: 'แสดงเต็มจอ' }));
    expect(screen.getByRole('button', { name: 'แสดงเต็มจอ' })).toBeInTheDocument();
  });
});
