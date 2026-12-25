import { useState } from 'react';
import { deviceCodeSchema } from '@/lib/deviceIdentity';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTalkAudio } from '@/features/talk/audio/talkAudio';
import { talkApi, type TalkStartResponse } from '@/features/talk/talk.api';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { apiError, signIn } from '@/test/renderPage';
import { deferred } from '@/test/deferred';
import {
  fakeTalkAudio,
  FakeWebSocket,
  installFakeMicrophone,
  removeFakeMicrophone,
} from '@/test/talkFakes';
import { STREAM_END_REASON, STREAM_STATUS, streamingApi, type LiveSession } from '../streaming.api';
import { LiveStreamDialog } from './LiveStreamDialog';

const feedback = vi.hoisted(() => ({ error: vi.fn(), warning: vi.fn() }));
vi.mock('@/components/ui/action-toast', () => ({ actionToast: feedback }));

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

vi.mock('@/providers/RealtimeProvider', () => ({ useRealtime: () => realtime.value }));

vi.mock('hls.js', () => ({
  default: { isSupported: () => false, Events: { ERROR: 'hlsError' } },
}));

vi.mock('../streaming.api', async () => {
  const actual = await vi.importActual<typeof import('../streaming.api')>('../streaming.api');
  return {
    ...actual,
    streamingApi: {
      startLive: vi.fn(),
      stopLive: vi.fn(),
      mySessions: vi.fn(),
    },
  };
});

vi.mock('@/features/talk/audio/talkAudio', () => ({ createTalkAudio: vi.fn() }));

vi.mock('@/features/talk/talk.api', async () => {
  const actual = await vi.importActual<typeof import('@/features/talk/talk.api')>(
    '@/features/talk/talk.api',
  );
  return {
    ...actual,
    talkApi: { occupancy: vi.fn(), start: vi.fn(), stop: vi.fn(), stopOnUnload: vi.fn() },
  };
});

const SESSION: LiveSession = {
  sessionToken: 'tok-live',
  protocol: 1,
  device: { id: 'd1', deviceCode: 'BC-001', deviceName: 'หน่วยลาดตระเวน 1' },
  channel: 1,
  playbackUrl: '/api/streams/tok-live/playlist.m3u8?s=sealed',
  idleTimeoutSeconds: 300,
};

const TALK: TalkStartResponse = {
  talkSessionId: '77',
  wsUrl: '/api/talk/ws?ticket=abc',
  uplinkSampleRate: 8000,
  downlinkSampleRate: 8000,
  frameMs: 40,
  maxSeconds: 600,
};

const DEVICE = { deviceCode: deviceCodeSchema.parse('BC-001'), deviceName: 'หน่วยลาดตระเวน 1', onlineStatus: 1 };

function Harness({ withLocation = false }: { withLocation?: boolean }) {
  const [open, setOpen] = useState(true);
  return open ? (
    <LiveStreamDialog device={DEVICE} onClose={() => setOpen(false)} locationPanel={withLocation ? <section /> : undefined} />
  ) : null;
}

function renderDialog(withLocation = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <LanguageProvider>
        <Harness withLocation={withLocation} />
      </LanguageProvider>
    </QueryClientProvider>,
  );
}

async function startCall() {
  const video = await screen.findByLabelText<HTMLVideoElement>('ภาพสดจากกล้อง');
  fireEvent.loadedData(video);
  const button = await screen.findByRole('button', { name: 'เริ่มพูดไปที่กล้อง' });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
  await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
  act(() => FakeWebSocket.latest().ready());
  await screen.findByRole('button', { name: 'จบการสนทนา' });
}

beforeEach(() => {
  vi.resetAllMocks();
  feedback.error.mockReturnValue('live-dialog-error');
  realtime.listeners.clear();
  FakeWebSocket.instances = [];
  vi.stubGlobal('WebSocket', FakeWebSocket);
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('AudioWorkletNode', class {});
  installFakeMicrophone();
  vi.mocked(createTalkAudio).mockReturnValue(fakeTalkAudio());
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe');
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.mocked(streamingApi.startLive).mockResolvedValue(SESSION);
  vi.mocked(streamingApi.stopLive).mockResolvedValue({ success: true });
  vi.mocked(streamingApi.mySessions).mockResolvedValue({ data: [], limit: 4 });
  vi.mocked(talkApi.start).mockResolvedValue(TALK);
  vi.mocked(talkApi.occupancy).mockResolvedValue([]);
  vi.mocked(talkApi.stop).mockResolvedValue({
    talkSessionId: '77',
    status: 3,
    endReason: 1,
    durationSeconds: 3,
  });
  signIn(['streaming:view-live', 'streaming:talk']);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  removeFakeMicrophone();
});

describe('LiveStreamDialog — คุยผ่านกล้อง', () => {
  it('refreshes after a simultaneous attempt loses the lock and clears the old speaker on release', async () => {
    const call = { deviceCode: DEVICE.deviceCode, speakerName: 'สมชาย ใจดี', connecting: false };
    vi.mocked(talkApi.start).mockRejectedValueOnce(
      apiError(409, { code: 'TALK_DEVICE_BUSY', message: 'สมชาย ใจดี กำลังคุยอยู่' }),
    );
    renderDialog();
    fireEvent.loadedData(await screen.findByLabelText('ภาพสดจากกล้อง'));
    const mic = screen.getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' });
    await waitFor(() => expect(mic).toBeEnabled());
    vi.mocked(talkApi.occupancy).mockResolvedValueOnce([call]);
    await userEvent.click(mic);
    await screen.findByText('สมชาย ใจดี กำลังคุยอยู่');
    expect(feedback.warning).toHaveBeenCalledOnce();
    expect(mic).toBeDisabled();
    expect(FakeWebSocket.instances).toHaveLength(0);
    act(() => realtime.listeners.get('talk:changed')!(undefined));
    await waitFor(() => expect(mic).toBeEnabled());
    expect(screen.queryByText(/สมชาย/)).toBeNull();
  });

  it('keeps the button disabled if status is unavailable and recovers on the next update', async () => {
    vi.mocked(talkApi.occupancy).mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce([{ deviceCode: DEVICE.deviceCode, speakerName: '', connecting: false }]);
    renderDialog();
    fireEvent.loadedData(await screen.findByLabelText('ภาพสดจากกล้อง'));
    await screen.findByText(/ตรวจสอบสายไม่ได้/);
    const mic = screen.getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' });
    expect(mic).toBeDisabled();
    act(() => realtime.listeners.get('talk:changed')!(undefined));
    await screen.findByText('ผู้ใช้อื่น กำลังคุยอยู่');
    expect(mic).toBeDisabled();
    act(() => realtime.listeners.get('talk:changed')!(undefined));
    await waitFor(() => expect(mic).toBeEnabled());
  });

  it('blocks a new call until the latest occupancy snapshot clears, ignoring a stale response', async () => {
    const first = deferred<Awaited<ReturnType<typeof talkApi.occupancy>>>();
    const call = { deviceCode: DEVICE.deviceCode, speakerName: 'สมชาย ใจดี', connecting: false };
    vi.mocked(talkApi.occupancy).mockReturnValueOnce(first.promise).mockResolvedValue([call]);
    renderDialog();
    fireEvent.loadedData(await screen.findByLabelText('ภาพสดจากกล้อง'));
    await waitFor(() => expect(talkApi.occupancy).toHaveBeenCalledOnce());
    const mic = screen.getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' });
    expect(mic).toBeDisabled();
    act(() => realtime.listeners.get('talk:changed')!(undefined));
    await screen.findByText('สมชาย ใจดี กำลังคุยอยู่');
    await act(async () => first.resolve([]));
    expect(mic).toBeDisabled();
    expect(mic).toHaveAccessibleDescription('สมชาย ใจดี กำลังคุยอยู่');
    expect(talkApi.start).not.toHaveBeenCalled();
    vi.mocked(talkApi.occupancy).mockResolvedValue([]);
    act(() => realtime.listeners.get('talk:changed')!(undefined));
    await waitFor(() => expect(mic).toBeEnabled());
    expect(screen.queryByText(/สมชาย/)).toBeNull();
  });

  it('uses a toast for live errors and keeps retry available without an inline alert', async () => {
    vi.mocked(streamingApi.startLive).mockRejectedValueOnce(
      apiError(502, { code: 'LIVE_START_FAILED', message: 'ติดต่อกล้องไม่ได้' }),
    );
    renderDialog();

    await waitFor(() => expect(feedback.error).toHaveBeenCalledWith(
      'ขอภาพสดไม่สำเร็จ', 'ติดต่อกล้องไม่ได้',
    ));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'ลองอีกครั้ง' }));
    expect(await screen.findByLabelText('ภาพสดจากกล้อง')).toBeInTheDocument();
    expect(streamingApi.startLive).toHaveBeenCalledTimes(2);
  });

  it('keeps the tracking live session metadata visible without the idle-timeout explanation', async () => {
    renderDialog();
    expect(await screen.findByText('สด · CH 1')).toBeInTheDocument();
    expect(screen.queryByText(/ถ้าจอไม่ได้รับภาพนานเกิน/)).not.toBeInTheDocument();
  });

  it('puts the work-order live status beside the camera identity and drops the audit notice', async () => {
    renderDialog(true);
    const live = await screen.findByText('สด · CH 1');
    const header = screen.getByRole('heading', { name: 'หน่วยลาดตระเวน 1' }).closest('.work-order-live-dialog__header') as HTMLElement;

    expect(header).toContainElement(live);
    expect(within(header).getByText('เปิดดูอยู่ 0 จาก 4 จอ')).toBeInTheDocument();
    expect(screen.queryByText('การรับชมนี้ถูกบันทึกในบันทึกตรวจสอบ')).not.toBeInTheDocument();
  });

  it('keeps the live status and audit notice under the video outside work orders', async () => {
    renderDialog();
    const live = await screen.findByText('สด · CH 1');
    const header = screen.getByRole('heading', { name: 'หน่วยลาดตระเวน 1' }).parentElement?.parentElement as HTMLElement;

    expect(header).not.toContainElement(live);
    expect(screen.getByText('การรับชมนี้ถูกบันทึกในบันทึกตรวจสอบ')).toBeInTheDocument();
  });

  it('keeps a work-order stream open until a close button is used', async () => {
    const user = userEvent.setup();
    renderDialog(true);
    await screen.findByLabelText('ภาพสดจากกล้อง');

    fireEvent.pointerDown(document.body, { button: 0 });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(streamingApi.stopLive).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'ปิดหน้าต่าง' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(streamingApi.stopLive).toHaveBeenCalledWith('tok-live');
  });

  it('dialog ภาพสดกว้างได้ถึง 67rem และยังเว้นขอบ viewport บนจอ sm ขึ้นไป', () => {
    renderDialog();

    expect(screen.getByRole('dialog')).toHaveClass(
      'sm:w-[calc(100%-2rem)]',
      'sm:max-w-[67rem]',
    );
  });

  it('dialog ภาพสดยังเลื่อนแนวตั้งได้เมื่อความสูง viewport ไม่พอ', () => {
    renderDialog();

    expect(screen.getByRole('dialog')).toHaveClass('overflow-x-hidden', 'overflow-y-auto');
    expect(screen.getByRole('dialog')).not.toHaveClass('overflow-hidden');
  });

  it('ปุ่มคุยแสดงข้อความและปุ่มปิดจอยังอยู่ · รอเฟรมแรกของภาพสดก่อน แล้วจึงกดได้', async () => {
    const live = deferred<LiveSession>();
    vi.mocked(streamingApi.startLive).mockReturnValue(live.promise);
    renderDialog();

    const talkButton = screen.getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' });
    expect(talkButton).toBeDisabled();
    expect(talkButton).toHaveAccessibleDescription('รอภาพสดเชื่อมต่อก่อน');

    const close = screen.getByRole('button', { name: 'ปิดจอ' });
    const footer = close.parentElement as HTMLElement;
    expect(footer.firstElementChild).toContainElement(talkButton);
    expect(footer.lastElementChild).toBe(close);

    act(() => live.resolve(SESSION));

    const video = await screen.findByLabelText<HTMLVideoElement>('ภาพสดจากกล้อง');
    expect(talkButton).toBeDisabled();
    expect(talkButton).toHaveAccessibleDescription('รอภาพสดเชื่อมต่อก่อน');

    fireEvent.loadedData(video);
    await waitFor(() => expect(talkButton).toBeEnabled());
    expect(talkButton).toHaveAccessibleDescription('แนะนำให้ใช้หูฟังเพื่อป้องกันเสียงสะท้อน');
  });

  it('ไม่มีสิทธิ์ streaming:talk → ไม่แสดงส่วนคุยผ่านกล้อง · ปุ่มปิดจอยังอยู่', async () => {
    signIn(['streaming:view-live']);
    renderDialog();
    await screen.findByLabelText('ภาพสดจากกล้อง');

    expect(screen.queryByRole('button', { name: 'เริ่มพูดไปที่กล้อง' })).toBeNull();
    expect(screen.getByRole('button', { name: 'ปิดจอ' })).toBeInTheDocument();
  });

  it('ไม่ใช่ secure context → disable "เบราว์เซอร์นี้ใช้ไมโครโฟนไม่ได้"', async () => {
    vi.stubGlobal('isSecureContext', false);
    renderDialog();
    await screen.findByLabelText('ภาพสดจากกล้อง');

    expect(screen.getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' })).toHaveAccessibleDescription(
      'เบราว์เซอร์นี้ใช้ไมโครโฟนไม่ได้',
    );
  });

  it('**ระหว่างคุยวิดีโอถูกบังคับ mute** — กด unmute ก็ถูก mute กลับ · วางสายแล้วปล่อย', async () => {
    renderDialog();
    const video = await screen.findByLabelText<HTMLVideoElement>('ภาพสดจากกล้อง');
    await startCall();

    video.muted = false;
    fireEvent(video, new Event('volumechange'));
    expect(video.muted).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: 'จบการสนทนา' }));
    await screen.findByText('จบการสนทนาแล้ว');
    expect(screen.getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'ลองใหม่' })).toBeNull();

    video.muted = false;
    fireEvent(video, new Event('volumechange'));
    expect(video.muted).toBe(false);
  });

  it('**server ปิดภาพสด (stream:status ENDED) ระหว่างคุย → วางสายทันที** และปุ่มเริ่มพูดไปที่กล้องรอภาพสด', async () => {
    renderDialog();
    await startCall();

    act(() =>
      realtime.listeners.get('stream:status')?.({
        sessionToken: 'tok-live',
        deviceId: 'd1',
        status: STREAM_STATUS.ENDED,
        endReason: STREAM_END_REASON.POLICY_DISABLED,
      }),
    );

    await screen.findByText('สายถูกตัดเนื่องจากสิทธิ์หรือสถานะอุปกรณ์เปลี่ยน');
    expect(talkApi.stop).toHaveBeenCalledWith('77');
    expect(FakeWebSocket.latest().close).toHaveBeenCalledWith(1000);
    const talkButton = screen.getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' });
    expect(talkButton).toBeDisabled();
    expect(talkButton).toHaveAccessibleDescription(/รอภาพสดเชื่อมต่อก่อน/);
  });

  it('**ปิด dialog ระหว่างคุย → stop แบบ keepalive + ปิด WS 1000** และปิดจอภาพสดตามเดิม', async () => {
    renderDialog();
    await startCall();

    await userEvent.click(screen.getByRole('button', { name: 'ปิดจอ' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(talkApi.stopOnUnload).toHaveBeenCalledWith('77');
    expect(FakeWebSocket.latest().close).toHaveBeenCalledWith(1000);
    expect(streamingApi.stopLive).toHaveBeenCalledWith('tok-live');
  });
});

describe('LiveStreamDialog — camera identity', () => {
  it('titles an unnamed camera by its code and says it has no name', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LanguageProvider>
          <LiveStreamDialog device={{ deviceCode: deviceCodeSchema.parse('BC-009'), deviceName: '  ' }} onClose={() => undefined} />
        </LanguageProvider>
      </QueryClientProvider>,
    );
    await screen.findByLabelText('ภาพสดจากกล้อง');

    expect(screen.getByRole('heading', { name: 'BC-009' })).toBeInTheDocument();
    expect(screen.getByText('กล้องไม่มีชื่อ')).toBeInTheDocument();
  });

  it('shows the code under a named camera title', async () => {
    renderDialog();
    await screen.findByLabelText('ภาพสดจากกล้อง');

    expect(screen.getByRole('heading', { name: 'หน่วยลาดตระเวน 1' })).toBeInTheDocument();
    expect(screen.getByText('BC-001')).toBeInTheDocument();
  });
});
