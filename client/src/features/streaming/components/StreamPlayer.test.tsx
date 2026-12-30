import { StrictMode, type ReactNode } from 'react';
import { deviceCodeSchema } from '@/lib/deviceIdentity';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AxiosError, type AxiosResponse } from 'axios';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { useAuthStore } from '@/stores/authStore';
import { StreamPlayer } from './StreamPlayer';
import { STREAM_END_REASON, STREAM_STATUS, streamingApi, type LiveSession } from '../streaming.api';

const feedback = vi.hoisted(() => ({ error: vi.fn(), dismiss: vi.fn() }));
vi.mock('@/components/ui/action-toast', () => ({ actionToast: { error: feedback.error } }));
vi.mock('sonner', () => ({ toast: { dismiss: feedback.dismiss } }));

const realtime = vi.hoisted(() => {
  const listeners = new Map<string, (payload: unknown) => void>();
  return {
    listeners,
    value: {
      connected: true,
      subscribe: (event: string, listener: (payload: unknown) => void) => {
        listeners.set(event, listener);
        return () => {
          listeners.delete(event);
        };
      },
    },
  };
});

const hls = vi.hoisted(() => {
  type HlsEventData = { fatal?: boolean; details?: string };

  class FakeHls {
    static Events = { ERROR: 'hlsError', MANIFEST_PARSED: 'manifestParsed' };
    static isSupported = vi.fn(() => false);
    static latest: FakeHls | null = null;

    readonly handlers = new Map<string, (event: string, data: HlsEventData) => void>();
    readonly loadSource = vi.fn();
    readonly attachMedia = vi.fn();
    readonly destroy = vi.fn();

    constructor() {
      FakeHls.latest = this;
    }

    on = vi.fn((event: string, listener: (event: string, data: HlsEventData) => void) => {
      this.handlers.set(event, listener);
    });

    emit(event: string, data: HlsEventData = {}) {
      this.handlers.get(event)?.(event, data);
    }
  }

  return { FakeHls };
});

vi.mock('@/providers/RealtimeProvider', () => ({ useRealtime: () => realtime.value }));

vi.mock('hls.js', () => ({
  default: hls.FakeHls,
}));

vi.mock('../streaming.api', async () => {
  const actual = await vi.importActual<typeof import('../streaming.api')>('../streaming.api');
  return {
    ...actual,
    streamingApi: {
      startLive: vi.fn(),
      startPlayback: vi.fn(),
      stopLive: vi.fn(),
      mySessions: vi.fn(),
    },
  };
});

const SESSION: LiveSession = {
  sessionToken: 'tok-stream-player',
  protocol: 1,
  device: { id: '1', deviceCode: '1000027', deviceName: 'Bodytest' },
  channel: 1,
  playbackUrl: '/api/streams/tok-stream-player/playlist.m3u8?s=sealed',
  idleTimeoutSeconds: 300,
};

const DEVICE = { deviceCode: deviceCodeSchema.parse('1000027'), deviceName: 'Bodytest', onlineStatus: 1 };

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>{children}</LanguageProvider>
    </QueryClientProvider>
  );
}

function renderPlayer() {
  return render(<StreamPlayer device={DEVICE} />, { wrapper });
}

beforeEach(() => {
  vi.resetAllMocks();
  feedback.error.mockReturnValue('stream-error-toast');
  realtime.listeners.clear();
  hls.FakeHls.latest = null;
  hls.FakeHls.isSupported.mockReturnValue(false);
  window.localStorage.setItem('bodycam.language', 'th');
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe');
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.mocked(streamingApi.startLive).mockResolvedValue(SESSION);
  vi.mocked(streamingApi.startPlayback).mockResolvedValue({ ...SESSION, sessionToken: 'tok-pb' });
  vi.mocked(streamingApi.stopLive).mockResolvedValue({ success: true });
  vi.mocked(streamingApi.mySessions).mockResolvedValue({ data: [], limit: 4 });
  useAuthStore.setState({ accessToken: 'access-1' });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function withMediaSource() {
  vi.stubGlobal('MediaSource', class {});
}

describe('StreamPlayer', () => {
  it('stops a session that finishes opening after its screen was closed', async () => {
    let finish: (session: LiveSession) => void = () => undefined;
    vi.mocked(streamingApi.startLive).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const player = renderPlayer();
    await waitFor(() => expect(streamingApi.startLive).toHaveBeenCalledTimes(1));
    player.unmount();
    await act(async () => { finish(SESSION); });
    await waitFor(() => expect(streamingApi.stopLive).toHaveBeenCalledWith(SESSION.sessionToken));
  });

  it('เบราว์เซอร์เก่าที่ไม่มี video frame callback ใช้ loadeddata เป็น fallback', async () => {
    renderPlayer();

    const video = await screen.findByLabelText('ภาพสดจากกล้อง');

    expect(screen.getByText('กำลังขอภาพสดจากแพลตฟอร์มกล้อง…')).toBeInTheDocument();
    expect(video).not.toHaveAttribute('controls');

    fireEvent.loadedData(video);

    expect(screen.queryByText('กำลังขอภาพสดจากแพลตฟอร์มกล้อง…')).not.toBeInTheDocument();
    expect(video).toHaveAttribute('controls');
  });

  it('ยังไม่ถอดหน้าเชื่อมต่อจนกว่าเบราว์เซอร์จะวาดเฟรมแรกจริง', async () => {
    renderPlayer();

    const video = await screen.findByLabelText<HTMLVideoElement>('ภาพสดจากกล้อง');
    let presentFrame: VideoFrameRequestCallback | undefined;
    Object.defineProperty(video, 'requestVideoFrameCallback', {
      configurable: true,
      value: vi.fn((callback: VideoFrameRequestCallback) => {
        presentFrame = callback;
        return 1;
      }),
    });

    fireEvent.playing(video);

    expect(screen.getByText('กำลังขอภาพสดจากแพลตฟอร์มกล้อง…')).toBeInTheDocument();
    expect(video).not.toHaveAttribute('controls');

    act(() => presentFrame?.(0, {} as VideoFrameCallbackMetadata));

    expect(screen.queryByText('กำลังขอภาพสดจากแพลตฟอร์มกล้อง…')).not.toBeInTheDocument();
    expect(video).toHaveAttribute('controls');
  });

  it('ยอมรับ event playing เป็นสัญญาณว่าภาพพร้อมในเบราว์เซอร์ที่ไม่ส่ง loadeddata', async () => {
    renderPlayer();

    const video = await screen.findByLabelText('ภาพสดจากกล้อง');
    expect(screen.getByText('กำลังขอภาพสดจากแพลตฟอร์มกล้อง…')).toBeInTheDocument();

    fireEvent.playing(video);

    expect(screen.queryByText('กำลังขอภาพสดจากแพลตฟอร์มกล้อง…')).not.toBeInTheDocument();
    expect(video).toHaveAttribute('controls');
  });

  it('เส้นทาง hls.js เริ่มเล่นหลัง manifest พร้อมเหมือน player ระบบเก่า', async () => {
    withMediaSource();
    vi.mocked(HTMLMediaElement.prototype.canPlayType).mockReturnValue('');
    hls.FakeHls.isSupported.mockReturnValue(true);
    renderPlayer();

    const video = await screen.findByLabelText<HTMLVideoElement>('ภาพสดจากกล้อง');
    await waitFor(() => expect(hls.FakeHls.latest?.attachMedia).toHaveBeenCalledWith(video));
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();

    act(() => hls.FakeHls.latest?.emit('manifestParsed'));

    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
  });

  it('**Safari: เล่น native ได้แต่มี MSE -> ใช้ hls.js** ไม่ตั้ง video.src เป็น playlist', async () => {
    withMediaSource();
    hls.FakeHls.isSupported.mockReturnValue(true);
    renderPlayer();

    const video = await screen.findByLabelText<HTMLVideoElement>('ภาพสดจากกล้อง');
    await waitFor(() => expect(hls.FakeHls.latest?.attachMedia).toHaveBeenCalledWith(video));
    expect(hls.FakeHls.latest?.loadSource).toHaveBeenCalledWith(SESSION.playbackUrl);
    expect(video.getAttribute('src')).toBeNull();
  });

  it('ไม่มี MSE เลย (iOS ก่อน 17.1) -> native ทันที ไม่โหลด hls.js', async () => {
    renderPlayer();

    const video = await screen.findByLabelText<HTMLVideoElement>('ภาพสดจากกล้อง');
    await waitFor(() => expect(video.getAttribute('src')).toBe(SESSION.playbackUrl));
    expect(hls.FakeHls.isSupported).not.toHaveBeenCalled();
    expect(hls.FakeHls.latest).toBeNull();
  });

  it('**native เล่นไม่ได้ -> บอกผู้ใช้พร้อมเหตุผลจากเบราว์เซอร์** ไม่ค้างหน้ากำลังเชื่อมต่อ', async () => {
    renderPlayer();

    const video = await screen.findByLabelText<HTMLVideoElement>('ภาพสดจากกล้อง');
    await waitFor(() => expect(video.getAttribute('src')).toBe(SESSION.playbackUrl));
    Object.defineProperty(video, 'error', {
      configurable: true,
      value: { code: 4, message: 'CoreMediaErrorDomain error -12927' },
    });
    fireEvent.error(video);

    expect(
      await screen.findByText('เล่นภาพไม่ได้ (CoreMediaErrorDomain error -12927)'),
    ).toBeInTheDocument();
  });

  it('hls.js error ร้ายแรง -> แสดงรายละเอียดจาก hls.js ต่อท้าย', async () => {
    withMediaSource();
    hls.FakeHls.isSupported.mockReturnValue(true);
    renderPlayer();

    await waitFor(() => expect(hls.FakeHls.latest?.attachMedia).toHaveBeenCalled());
    act(() => hls.FakeHls.latest?.emit('hlsError', { fatal: true, details: 'fragLoadError' }));

    expect(await screen.findByText('เล่นภาพไม่ได้ (fragLoadError)')).toBeInTheDocument();
  });

  it('ไม่แสดงคำเตือน OnlineStatus ซ้ำกับข้อผิดพลาดของสตรีม', async () => {
    render(
      <StreamPlayer device={{ ...DEVICE, onlineStatus: 2 }} />,
      { wrapper },
    );

    await screen.findByLabelText('ภาพสดจากกล้อง');
    expect(
      screen.queryByText(
        'ระบบตรวจว่าอุปกรณ์นี้ขาดการติดต่อ — เปิดดูได้ แต่แพลตฟอร์มอาจไม่มีภาพให้',
      ),
    ).not.toBeInTheDocument();
  });
});

describe('StreamPlayer — ส่วนที่สายคุยผ่านกล้องใช้', () => {
  it('**แจ้ง onSessionChange หลังภาพเฟรมแรกพร้อม และแจ้ง null เมื่อ server ปิดจอ** (stream:status ENDED)', async () => {
    const onSessionChange = vi.fn();
    render(<StreamPlayer device={DEVICE} onSessionChange={onSessionChange} />, { wrapper });

    const video = await screen.findByLabelText<HTMLVideoElement>('ภาพสดจากกล้อง');
    expect(onSessionChange).not.toHaveBeenCalledWith(SESSION);

    fireEvent.loadedData(video);
    await waitFor(() => expect(onSessionChange).toHaveBeenLastCalledWith(SESSION));

    act(() =>
      realtime.listeners.get('stream:status')?.({
        sessionToken: SESSION.sessionToken,
        deviceId: SESSION.device.id,
        status: STREAM_STATUS.ENDED,
        endReason: STREAM_END_REASON.POLICY_DISABLED,
      }),
    );

    expect(onSessionChange).toHaveBeenLastCalledWith(null);
  });

  it('โหมด playback ไม่แจ้ง session ให้ผูกสายคุย (คุยได้เฉพาะภาพสด)', async () => {
    const onSessionChange = vi.fn();
    render(
      <StreamPlayer
        device={DEVICE}
        playback={{ startAt: '2026-09-24T01:00:00.000Z', endAt: '2026-09-24T01:10:00.000Z' }}
        onSessionChange={onSessionChange}
      />,
      { wrapper },
    );

    await screen.findByLabelText('วิดีโอย้อนหลังจากกล้อง Bodytest');
    expect(onSessionChange).not.toHaveBeenCalledWith(expect.objectContaining({ channel: 1 }));
  });

  it('**forceMuted: วิดีโอถูก mute และ unmute ไม่ได้** จนกว่าจะเลิกบังคับ', async () => {
    const { rerender } = render(<StreamPlayer device={DEVICE} forceMuted />, { wrapper });
    const video = await screen.findByLabelText<HTMLVideoElement>('ภาพสดจากกล้อง');

    video.muted = false;
    fireEvent(video, new Event('volumechange'));
    expect(video.muted).toBe(true);

    rerender(<StreamPlayer device={DEVICE} forceMuted={false} />);
    video.muted = false;
    fireEvent(video, new Event('volumechange'));
    expect(video.muted).toBe(false);
  });
});

describe('StreamPlayer — จอย่อยและการคืนโควตา', () => {
  it('**quietErrors: เล่นภาพไม่ได้ = "ไม่พบสัญญาณ" · ลองใหม่ปิด session เดิมก่อนขอใหม่**', async () => {
    withMediaSource();
    vi.mocked(HTMLMediaElement.prototype.canPlayType).mockReturnValue('');
    hls.FakeHls.isSupported.mockReturnValue(true);
    const onSessionChange = vi.fn();
    render(<StreamPlayer device={DEVICE} compact fill quietErrors nativeControls={false} onSessionChange={onSessionChange} />, { wrapper });
    await waitFor(() => expect(hls.FakeHls.latest?.attachMedia).toHaveBeenCalled());
    const video = screen.getByLabelText('ภาพสดจากกล้อง');
    fireEvent.loadedData(video);
    expect(video).not.toHaveAttribute('controls');
    expect(onSessionChange).toHaveBeenLastCalledWith(SESSION);

    act(() => hls.FakeHls.latest?.emit('hlsError', { fatal: true, details: 'manifestLoadError' }));
    expect(onSessionChange).toHaveBeenLastCalledWith(null);

    expect(await screen.findByText('ไม่พบสัญญาณ')).toBeInTheDocument();
    expect(screen.queryByText(/manifestLoadError/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'ลองอีกครั้ง' }));

    await waitFor(() => expect(streamingApi.stopLive).toHaveBeenCalledWith(SESSION.sessionToken));
    await waitFor(() => expect(streamingApi.startLive).toHaveBeenCalledTimes(2));
  });

  it('compact: ไม่แสดงแถบโควตา คำเตือน audit และ idle hint และไม่ยิง /streams/sessions เอง', async () => {
    render(<StreamPlayer device={DEVICE} compact />, { wrapper });

    await screen.findByLabelText('ภาพสดจากกล้อง');

    expect(screen.queryByText('การรับชมนี้ถูกบันทึกในบันทึกตรวจสอบ')).toBeNull();
    expect(screen.queryByText(/เปิดดูอยู่/)).toBeNull();
    expect(screen.queryByText(/ระบบจะปิดจอให้เอง/)).toBeNull();
    expect(streamingApi.mySessions).not.toHaveBeenCalled();
  });

  it('**สลับกล้องตอนโควตาเต็ม: จอใหม่รอ stop ของจอเดิมก่อนขอภาพ** ไม่งั้นได้ 429', async () => {
    let finishStop: () => void = () => undefined;
    vi.mocked(streamingApi.stopLive).mockImplementation(
      () =>
        new Promise((resolve) => {
          finishStop = () => resolve(undefined as never);
        }),
    );

    const first = render(<StreamPlayer device={DEVICE} compact />, { wrapper });
    await first.findByLabelText('ภาพสดจากกล้อง');
    first.unmount();
    expect(streamingApi.stopLive).toHaveBeenCalledWith(SESSION.sessionToken);

    render(<StreamPlayer device={{ ...DEVICE, deviceCode: deviceCodeSchema.parse('1000057') }} compact />, { wrapper });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(streamingApi.startLive).toHaveBeenCalledTimes(1);

    finishStop();
    await waitFor(() =>
      expect(streamingApi.startLive).toHaveBeenLastCalledWith({ DeviceCode: '1000057' }),
    );
    vi.mocked(streamingApi.stopLive).mockResolvedValue(undefined as never);
  });

  it('**ปิดแท็บ/รีโหลด: ส่ง stop ด้วย keepalive fetch** แล้วไม่ stop ซ้ำตอน unmount', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null));
    vi.stubGlobal('fetch', fetchMock);
    useAuthStore.setState({ accessToken: 'access-1' });
    try {
      const { unmount } = renderPlayer();
      await screen.findByLabelText('ภาพสดจากกล้อง');

      window.dispatchEvent(new Event('pagehide'));

      expect(fetchMock).toHaveBeenCalledWith(
        `/api/streams/${SESSION.sessionToken}/stop`,
        expect.objectContaining({ method: 'POST', keepalive: true }),
      );
      unmount();
      expect(streamingApi.stopLive).not.toHaveBeenCalled();
    } finally {
      useAuthStore.setState({ accessToken: null });
    }
  });
});

describe('StreamPlayer — ถ้อยคำของโหมดย้อนหลัง', () => {
  const PLAYBACK = { startAt: '2026-09-24T01:00:00.000Z', endAt: '2026-09-24T01:10:00.000Z' };
  const rejected = (status: number, message: string) =>
    new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, undefined, {
      status,
      data: { code: 'RECORDING_NOT_FOUND', message },
    } as AxiosResponse);

  it('ระหว่างเปิดวิดีโอ ใช้ข้อความย้อนหลัง ไม่ใช่ภาพสด และ video label เป็นของย้อนหลัง', async () => {
    render(<StreamPlayer device={DEVICE} playback={PLAYBACK} />, { wrapper });

    const video = await screen.findByLabelText('วิดีโอย้อนหลังจากกล้อง Bodytest');
    expect(screen.getByText('กำลังเปิดวิดีโอย้อนหลัง…')).toBeInTheDocument();
    expect(screen.queryByText('กำลังขอภาพสดจากแพลตฟอร์มกล้อง…')).toBeNull();
    expect(screen.getByText(/ไม่ได้รับวิดีโอนานเกิน 300 วินาที/)).toBeInTheDocument();
    fireEvent.loadedData(video);
    expect(screen.queryByText('กำลังเปิดวิดีโอย้อนหลัง…')).toBeNull();
  });

  it('เปิดไม่สำเร็จ: หัวข้อเป็นของย้อนหลัง แสดงข้อความจาก server และไม่บอกว่ากล้องออฟไลน์', async () => {
    vi.mocked(streamingApi.startPlayback).mockRejectedValue(
      rejected(404, 'ไม่พบไฟล์บันทึกในช่วงเวลานี้'),
    );
    render(<StreamPlayer device={DEVICE} playback={PLAYBACK} />, { wrapper });

    expect(await screen.findByText('เปิดวิดีโอย้อนหลังไม่สำเร็จ')).toBeInTheDocument();
    expect(screen.getAllByText('ไม่พบไฟล์บันทึกในช่วงเวลานี้').length).toBeGreaterThan(0);
    expect(screen.queryByText('ขอภาพสดไม่สำเร็จ')).toBeNull();
    expect(screen.queryByText(/กล้องออฟไลน์/)).toBeNull();
    expect(screen.queryByText('ไม่มีสัญญาณวิดีโอ')).toBeNull();
    expect(feedback.error).not.toHaveBeenCalled();
  });

  it('toast feedback reports playback failure without inserting an alert above the video', async () => {
    vi.mocked(streamingApi.startPlayback).mockRejectedValueOnce(rejected(404, 'ไม่พบไฟล์บันทึกในช่วงเวลานี้'))
      .mockResolvedValueOnce({ ...SESSION, sessionToken: 'tok-pb-retry' });
    const { unmount } = render(<StreamPlayer device={DEVICE} playback={PLAYBACK} errorFeedback="toast" />, { wrapper });
    await waitFor(() => expect(feedback.error).toHaveBeenCalledWith(
      'เปิดวิดีโอย้อนหลังไม่สำเร็จ', 'ไม่พบไฟล์บันทึกในช่วงเวลานี้',
    ));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('ไม่พบไฟล์บันทึกในช่วงเวลานี้').closest('.stream-stage')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ลองอีกครั้ง' }));
    await screen.findByLabelText('วิดีโอย้อนหลังจากกล้อง Bodytest');
    expect(streamingApi.startPlayback).toHaveBeenCalledTimes(2);
    expect(vi.mocked(streamingApi.startPlayback).mock.calls[1]).toEqual(vi.mocked(streamingApi.startPlayback).mock.calls[0]);
    unmount();
    expect(feedback.dismiss).toHaveBeenCalledWith('stream-error-toast');
  });

  it('can replay an expired playback session while errors use toast feedback', async () => {
    render(<StreamPlayer device={DEVICE} playback={PLAYBACK} errorFeedback="toast" />, { wrapper });
    await screen.findByLabelText('วิดีโอย้อนหลังจากกล้อง Bodytest');
    act(() => realtime.listeners.get('stream:status')?.({
      sessionToken: 'tok-pb', deviceId: SESSION.device.id, status: STREAM_STATUS.ENDED, endReason: STREAM_END_REASON.EXPIRED,
    }));
    fireEvent.click(await screen.findByRole('button', { name: 'เล่นอีกครั้ง' }));
    await waitFor(() => expect(streamingApi.startPlayback).toHaveBeenCalledTimes(2));
    expect(vi.mocked(streamingApi.startPlayback).mock.calls[1]).toEqual(vi.mocked(streamingApi.startPlayback).mock.calls[0]);
  });

  it('server ปิดจอย้อนหลังแล้ว: เวทีบอก "เล่นจบแล้ว" ไม่ใช่กล้องออฟไลน์', async () => {
    render(<StreamPlayer device={DEVICE} playback={PLAYBACK} />, { wrapper });
    await screen.findByLabelText('วิดีโอย้อนหลังจากกล้อง Bodytest');

    act(() =>
      realtime.listeners.get('stream:status')?.({
        sessionToken: 'tok-pb',
        deviceId: SESSION.device.id,
        status: STREAM_STATUS.ENDED,
        endReason: STREAM_END_REASON.EXPIRED,
      }),
    );

    expect(await screen.findByText('เล่นจบแล้ว')).toBeInTheDocument();
    expect(screen.queryByText(/กล้องออฟไลน์/)).toBeNull();
    expect(screen.queryByText('ไม่มีสัญญาณวิดีโอ')).toBeNull();
  });

  it('โหมดภาพสดยังใช้ถ้อยคำเดิมทุกจุด', async () => {
    vi.mocked(streamingApi.startLive).mockRejectedValue(rejected(502, 'ขอภาพไม่ได้'));
    renderPlayer();

    expect(await screen.findByText('ขอภาพสดไม่สำเร็จ')).toBeInTheDocument();
    expect(screen.getByText('ไม่มีสัญญาณวิดีโอ')).toBeInTheDocument();
    expect(screen.getByText('กล้องออฟไลน์ · ยังไม่ได้เชื่อมต่อแหล่งสัญญาณ')).toBeInTheDocument();
  });

  it('โหมดภาพสดระหว่างเปิดยังบอกว่ากำลังขอภาพสด', async () => {
    renderPlayer();
    await screen.findByLabelText('ภาพสดจากกล้อง');
    expect(screen.getByText('กำลังขอภาพสดจากแพลตฟอร์มกล้อง…')).toBeInTheDocument();
    expect(screen.getByText(/ไม่ได้รับภาพนานเกิน 300 วินาที/)).toBeInTheDocument();
  });
});

describe('StreamPlayer — remaining edges', () => {
  it('asks for the first frame once and cancels it when the screen closes before it arrives', async () => {
    const { unmount } = renderPlayer();
    const video = await screen.findByLabelText<HTMLVideoElement>('ภาพสดจากกล้อง');
    const requestVideoFrameCallback = vi.fn(() => 7);
    const cancelVideoFrameCallback = vi.fn();
    Object.defineProperty(video, 'requestVideoFrameCallback', { configurable: true, value: requestVideoFrameCallback });
    Object.defineProperty(video, 'cancelVideoFrameCallback', { configurable: true, value: cancelVideoFrameCallback });

    fireEvent.playing(video);
    fireEvent.loadedData(video);

    expect(requestVideoFrameCallback).toHaveBeenCalledTimes(1);
    unmount();
    expect(cancelVideoFrameCallback).toHaveBeenCalledWith(7);
  });

  it('ignores further media events once the first frame is shown', async () => {
    renderPlayer();
    const video = await screen.findByLabelText<HTMLVideoElement>('ภาพสดจากกล้อง');
    fireEvent.loadedData(video);
    const requestVideoFrameCallback = vi.fn(() => 1);
    Object.defineProperty(video, 'requestVideoFrameCallback', { configurable: true, value: requestVideoFrameCallback });

    fireEvent.playing(video);

    expect(requestVideoFrameCallback).not.toHaveBeenCalled();
    expect(video).toHaveAttribute('controls');
  });

  it('starts only once under StrictMode', async () => {
    render(<StrictMode><StreamPlayer device={DEVICE} /></StrictMode>, { wrapper });
    await screen.findByLabelText('ภาพสดจากกล้อง');
    expect(streamingApi.startLive).toHaveBeenCalledTimes(1);
  });

  it('falls back to the generic start error and retries from the inline alert', async () => {
    vi.mocked(streamingApi.startLive).mockRejectedValueOnce(new Error('network'));
    render(<StreamPlayer device={DEVICE} fill />, { wrapper });

    const feedbackPanel = await waitFor(() => {
      const panel = document.querySelector('[data-slot="stream-feedback"]');
      expect(panel).not.toBeNull();
      return panel as HTMLElement;
    });
    expect(feedbackPanel).toHaveClass('absolute');
    expect(screen.getAllByText('ขอภาพสดไม่สำเร็จ')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'ลองอีกครั้ง' }));

    expect(await screen.findByLabelText('ภาพสดจากกล้อง')).toBeInTheDocument();
    expect(streamingApi.startLive).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[data-slot="stream-feedback"]')).toBeNull();
  });

  it('sends the page-hide stop only once', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null));
    vi.stubGlobal('fetch', fetchMock);
    useAuthStore.setState({ accessToken: 'access-1' });
    try {
      renderPlayer();
      await screen.findByLabelText('ภาพสดจากกล้อง');
      window.dispatchEvent(new Event('pagehide'));
      window.dispatchEvent(new Event('pagehide'));
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      useAuthStore.setState({ accessToken: null });
    }
  });

  it.each([
    ['before', ['status', 'player']],
    ['after', ['player', 'status']],
  ])('keeps the reason given by the server when it arrives %s the player notices the video is gone', async (_order, events) => {
    withMediaSource();
    hls.FakeHls.isSupported.mockReturnValue(true);
    renderPlayer();
    await screen.findByLabelText('ภาพสดจากกล้อง');
    await waitFor(() => expect(hls.FakeHls.latest).not.toBeNull());
    const happen: Record<string, () => void> = {
      status: () => realtime.listeners.get('stream:status')?.({
        sessionToken: SESSION.sessionToken,
        deviceId: SESSION.device.id,
        status: STREAM_STATUS.ENDED,
        endReason: STREAM_END_REASON.POLICY_DISABLED,
      }),
      player: () => hls.FakeHls.latest?.emit('hlsError', { fatal: true, details: 'levelLoadError' }),
    };

    for (const event of events) act(() => happen[event]!());

    expect(screen.getByText('ผู้ดูแลระบบปิดสิทธิ์ดูภาพของบทบาทคุณ จอนี้จึงถูกปิด')).toBeInTheDocument();
    expect(screen.queryByText(/levelLoadError/)).toBeNull();
  });

  it('ignores status events of other sessions and statuses other than ended', async () => {
    const onSessionChange = vi.fn();
    render(<StreamPlayer device={DEVICE} onSessionChange={onSessionChange} />, { wrapper });
    const video = await screen.findByLabelText('ภาพสดจากกล้อง');
    fireEvent.loadedData(video);
    await waitFor(() => expect(onSessionChange).toHaveBeenLastCalledWith(SESSION));

    act(() => realtime.listeners.get('stream:status')?.({ sessionToken: 'other', deviceId: '9', status: STREAM_STATUS.ENDED }));
    act(() => realtime.listeners.get('stream:status')?.({ sessionToken: SESSION.sessionToken, deviceId: '1', status: STREAM_STATUS.ACTIVE }));

    expect(onSessionChange).toHaveBeenLastCalledWith(SESSION);
    expect(screen.getByLabelText('ภาพสดจากกล้อง')).toBeInTheDocument();
  });

  it('says the browser cannot play HLS when neither hls.js nor native playback works', async () => {
    vi.mocked(HTMLMediaElement.prototype.canPlayType).mockReturnValue('');
    renderPlayer();
    expect(await screen.findByText(/^เบราว์เซอร์นี้เล่นภาพสด \(HLS\) ไม่ได้/)).toBeInTheDocument();
  });

  it('tolerates a refused native autoplay and reports a native error without detail', async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(new Error('NotAllowedError'));
    renderPlayer();
    const video = await screen.findByLabelText<HTMLVideoElement>('ภาพสดจากกล้อง');
    await waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalled());

    fireEvent.error(video);

    await waitFor(() => expect(screen.getAllByText('เล่นภาพไม่ได้')).toHaveLength(2));
  });

  it('ignores non-fatal hls.js errors and tolerates a refused autoplay after the manifest', async () => {
    withMediaSource();
    hls.FakeHls.isSupported.mockReturnValue(true);
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(new Error('NotAllowedError'));
    renderPlayer();
    await waitFor(() => expect(hls.FakeHls.latest?.attachMedia).toHaveBeenCalled());

    act(() => hls.FakeHls.latest?.emit('hlsError', { fatal: false, details: 'bufferStalledError' }));
    act(() => hls.FakeHls.latest?.emit('manifestParsed'));
    await waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1));

    expect(screen.queryByText(/bufferStalledError/)).toBeNull();
    expect(screen.getByLabelText('ภาพสดจากกล้อง')).toBeInTheDocument();
  });

  it('labels playback of an unnamed camera by its code and can hide the audit notice', async () => {
    render(
      <StreamPlayer device={{ deviceCode: deviceCodeSchema.parse('1000027'), deviceName: null }} playback={{ startAt: '2026-09-24T01:00:00.000Z', endAt: '2026-09-24T01:10:00.000Z' }} hideAuditNotice />,
      { wrapper },
    );
    expect(await screen.findByLabelText('วิดีโอย้อนหลังจากกล้อง 1000027')).toBeInTheDocument();
    expect(screen.getByText('ย้อนหลัง · CH 1')).toBeInTheDocument();
    expect(screen.queryByText('การรับชมนี้ถูกบันทึกในบันทึกตรวจสอบ')).toBeNull();
  });

  it('quietErrors: a full quota says so instead of no signal', async () => {
    vi.mocked(streamingApi.startLive).mockRejectedValue(
      new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, undefined, { status: 429, data: { code: 'STREAM_QUOTA_EXCEEDED' } } as AxiosResponse),
    );
    render(<StreamPlayer device={DEVICE} compact fill quietErrors />, { wrapper });
    expect(await screen.findByText('เปิดดูพร้อมกันครบโควตาแล้ว ให้ปิดจออื่นก่อน')).toBeInTheDocument();
  });
});
