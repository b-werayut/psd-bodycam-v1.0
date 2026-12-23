import { useEffect } from 'react';
import { deviceCodeSchema, deviceIdSchema } from '@/lib/deviceIdentity';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TalkSession, TalkState } from '@/features/talk/useTalkSession';
import { renderWithProviders, signIn } from '@/test/renderPage';
import { LiveWallPage } from './LiveWallPage';
import { streamingApi, type WallDevice } from './streaming.api';
import { WALL_CAMERA_MIME } from './components/LiveWallCameraList';

vi.mock('./streaming.api', async (original) => ({
  ...await original<typeof import('./streaming.api')>(),
  streamingApi: { devices: vi.fn(), mySessions: vi.fn() },
}));
const wallPlayer = vi.hoisted(() => ({ silent: new Set<string>(), sessions: new Map<string, unknown>() }));
vi.mock('./components/StreamPlayer', () => ({
  StreamPlayer: ({ device, onSessionChange, forceMuted }: { device: { deviceCode: string }; onSessionChange?: (session: unknown) => void; forceMuted?: boolean }) => {
    useEffect(() => {
      if (wallPlayer.silent.has(device.deviceCode)) return;
      const session = wallPlayer.sessions.get(device.deviceCode) ?? { sessionToken: `tok-${device.deviceCode}`, protocol: 1, device: { id: device.deviceCode, deviceCode: device.deviceCode, deviceName: null }, channel: 1, playbackUrl: '/x', idleTimeoutSeconds: 300 };
      wallPlayer.sessions.set(device.deviceCode, session);
      onSessionChange?.(session);
    }, [device.deviceCode, onSessionChange, forceMuted]);
    return <output>Playing {device.deviceCode}</output>;
  },
}));
vi.mock('@/features/talk/talkRules', async (original) => ({ ...await original<typeof import('@/features/talk/talkRules')>(), browserSupportsTalk: () => true }));
const talk = vi.hoisted(() => ({ stateByToken: new Map<string, string>(), lastToken: null as string | null, starts: 0 }));
vi.mock('@/features/talk/useTalkSession', async (original) => ({
  ...await original<typeof import('@/features/talk/useTalkSession')>(),
  useTalkSession: (token: string | null): TalkSession => {
    talk.lastToken = token;
    return {
      state: ((token && talk.stateByToken.get(token)) || 'idle') as TalkState,
      notice: null, elapsedSeconds: 0, maxSeconds: null, muted: false, micLevel: 0, readLevel: () => 0,
      start: () => { talk.starts += 1; }, hangUp: () => undefined, toggleMute: () => undefined, stop: () => undefined,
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
  talk.starts = 0;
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

describe('LiveWallPage — talk through the camera', () => {
  const talkPanel = () => document.querySelector<HTMLElement>('[data-slot="live-wall-talk"]')!;
  const tile = (n: number) => screen.getByRole('region', { name: new RegExp(`^จอ ${n}(?![0-9])`) });
  const selectButton = (n: number) => within(tile(n)).getByRole('button', { name: new RegExp(`^จอ ${n}(?![0-9])`) });

  it('shows the selected screen camera in the panel and the no-target hint on an empty screen', async () => {
    renderWall('?c=CAM-1&c=');
    await screen.findByText('Playing CAM-1');
    expect(within(talkPanel()).getByText('จอ 1 · Camera 1')).toBeInTheDocument();
    const button = within(talkPanel()).getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(talk.starts).toBe(1);
    fireEvent.click(selectButton(2));
    expect(within(talkPanel()).getByText('เลือกจอที่มีภาพสดก่อน')).toBeInTheDocument();
  });

  it('gives the talk panel space to the camera list on short screens until a live picture can be talked to', async () => {
    renderWall('?c=CAM-1&c=');
    await screen.findByText('Playing CAM-1');
    await waitFor(() => expect(talkPanel()).not.toHaveClass('short-panel:hidden'));
    fireEvent.click(selectButton(2));
    expect(talkPanel()).toHaveClass('short-panel:hidden');
  });

  it('hides the talk panel without streaming:talk while tiles still render', async () => {
    signIn([]);
    renderWall('?c=CAM-1&c=');
    await screen.findByText('Playing CAM-1');
    expect(talkPanel()).toBeNull();
    expect(tile(1)).toBeInTheDocument();
  });

  it('keeps the call on its original tile when the selection moves during a call', async () => {
    talk.stateByToken.set('tok-CAM-1', 'active');
    renderWall('?c=CAM-1&c=CAM-2');
    await within(tile(1)).findByText('กำลังคุย');
    fireEvent.click(selectButton(2));
    await screen.findByText('Playing CAM-2');
    await waitFor(() => expect(talk.lastToken).toBe('tok-CAM-1'));
    expect(within(talkPanel()).getByText('จอ 1 · Camera 1')).toBeInTheDocument();
    expect(within(tile(1)).getByText('กำลังคุย')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ซ่อนรายชื่อกล้อง' }));
    expect(within(talkPanel()).getByText('จอ 1 · Camera 1')).toBeVisible();
    expect(talk.lastToken).toBe('tok-CAM-1');
  });

  it('hands null to the hook when the talking tile is closed', async () => {
    talk.stateByToken.set('tok-CAM-1', 'active');
    renderWall('?c=CAM-1&c=');
    await within(tile(1)).findByText('กำลังคุย');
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
    expect(screen.getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' })).toBeDisabled();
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
    const talkButton = within(panel).getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' });
    expect(panel).toHaveClass('lg:w-[288px]');
    expect(panel).not.toHaveClass('invisible');

    fireEvent.click(screen.getByRole('button', { name: 'ซ่อนรายชื่อกล้อง' }));
    expect(list()).toBeNull();
    expect(panel).toHaveClass('invisible', 'lg:w-0');
    expect(panel).not.toHaveAttribute('hidden');
    expect(panel.firstElementChild).toHaveClass('lg:w-[288px]');
    expect(panel).toContainElement(talkButton);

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

  it('keeps talk under the wall for a selected live camera while the list is hidden', async () => {
    screenWidth(true);
    renderWall('?c=CAM-1&c=');
    await screen.findByText('Playing CAM-1');
    expect(await screen.findByText('จอ 1 · Camera 1', { selector: 'p' })).toBeVisible();
    fireEvent.click(heading(2));
    expect(screen.queryByRole('button', { name: 'เริ่มพูดไปที่กล้อง' })).toBeNull();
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
