import { act, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { refreshSession, refreshToken, resetRefreshState, type RefreshOutcome } from '@/lib/apiClient';
import { resetQueryCache } from '@/lib/queryClient';
import type { RealtimeEvent } from '@/lib/realtimeEvents';
import { connectRealtime, RECONNECT_SPREAD_MS } from '@/lib/socket';
import { useAuthStore } from '@/stores/authStore';
import { RealtimeProvider, useRealtime } from './RealtimeProvider';

vi.mock('@/lib/socket', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/socket')>()),
  connectRealtime: vi.fn(),
}));

vi.mock('@/lib/queryClient', () => ({ resetQueryCache: vi.fn() }));

vi.mock('@/lib/apiClient', () => ({
  refreshSession: vi.fn(),
  refreshToken: vi.fn(() => Promise.resolve('fresh-token')),
  resetRefreshState: vi.fn(),
}));

type Listener = (...args: unknown[]) => void;

function makeFakeSocket() {
  const listeners = new Map<string, Set<Listener>>();
  const socket = {
    connected: false,
    active: true,
    on: vi.fn((event: string, listener: Listener) => {
      const eventListeners = listeners.get(event) ?? new Set<Listener>();
      eventListeners.add(listener);
      listeners.set(event, eventListeners);
      return socket;
    }),
    off: vi.fn((event: string, listener: Listener) => {
      listeners.get(event)?.delete(listener);
      return socket;
    }),
    disconnect: vi.fn(() => socket),
    connect: vi.fn(() => socket),
  };

  return {
    socket,
    emit(event: string, ...args: unknown[]) {
      if (event === 'connect') socket.connected = true;
      if (event === 'disconnect') socket.connected = false;
      for (const listener of listeners.get(event) ?? []) listener(...args);
    },
    listenerCount(event: string) {
      return listeners.get(event)?.size ?? 0;
    },
  };
}

function Subscriber({
  event = 'alert:new',
  onEvent,
  onRender,
}: {
  event?: RealtimeEvent;
  onEvent: Listener;
  onRender?: () => void;
}) {
  const realtime = useRealtime();
  onRender?.();

  useEffect(() => realtime.subscribe(event, onEvent), [event, onEvent, realtime]);

  return <output aria-label="socket status">{realtime.connected ? 'connected' : 'offline'}</output>;
}

describe('RealtimeProvider', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useAuthStore.setState({ accessToken: 'token-a', user: null, notice: null });
    vi.mocked(refreshToken).mockResolvedValue('fresh-token');
  });

  it('creates one authenticated socket for multiple subscribers and exposes connection state', async () => {
    const fake = makeFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);
    const first = vi.fn();
    const second = vi.fn();

    render(
      <RealtimeProvider>
        <Subscriber onEvent={first} />
        <Subscriber onEvent={second} />
      </RealtimeProvider>,
    );

    await waitFor(() => expect(connectRealtime).toHaveBeenCalledTimes(1));
    expect(connectRealtime).toHaveBeenCalledWith(expect.any(Function));
    await waitFor(() => expect(fake.listenerCount('alert:new')).toBe(1));
    const alert = { title: 'Alert', message: 'Camera offline' };
    act(() => fake.emit('alert:new', alert));
    expect(first).toHaveBeenCalledWith(alert);
    expect(second).toHaveBeenCalledWith(alert);

    act(() => fake.emit('connect'));
    expect(screen.getAllByLabelText('socket status')[0]).toHaveTextContent('connected');
  });

  it('team leader does not open a socket', async () => {
    useAuthStore.setState({
      accessToken: 'token-a',
      user: {
        id: 'u9',
        username: 'lead',
        firstName: 'หัวหน้า',
        lastName: 'ทีม',
        email: null,
        roleCode: 'TEAM_LEADER',
        roleName: 'หัวหน้าทีม',
        permissions: ['work-orders:read'],
      },
    });
    const onEvent = vi.fn();

    render(
      <RealtimeProvider>
        <Subscriber onEvent={onEvent} />
      </RealtimeProvider>,
    );

    expect(screen.getByLabelText('socket status')).toHaveTextContent('offline');
    expect(connectRealtime).not.toHaveBeenCalled();
  });

  it('only forwards GPS batches whose points match the realtime contract', async () => {
    const fake = makeFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);
    const onEvent = vi.fn();
    const point = {
      deviceId: '1', lat: 13.75, lng: 100.5, speedKph: null, heading: null,
      recordedAt: '2026-11-23T03:00:00.000Z', isValidFix: true,
    };
    render(<RealtimeProvider><Subscriber event="gps:batch" onEvent={onEvent} /></RealtimeProvider>);
    await waitFor(() => expect(fake.listenerCount('gps:batch')).toBe(1));

    act(() => {
      fake.emit('gps:batch', { points: [point, { ...point, lat: '13.75' }] });
      fake.emit('gps:batch', { points: [point] });
    });

    expect(onEvent.mock.calls).toEqual([[{ points: [point] }]]);
  });

  it('อ่าน token สดจาก store ทุกครั้งที่ต่อ (ไม่ใช่ค่าที่จับไว้ตอนแรก)', async () => {
    const fake = makeFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);

    render(
      <RealtimeProvider>
        <Subscriber onEvent={vi.fn()} />
      </RealtimeProvider>,
    );
    await waitFor(() => expect(connectRealtime).toHaveBeenCalledTimes(1));

    const getToken = vi.mocked(connectRealtime).mock.calls[0][0];
    expect(getToken()).toBe('token-a');

    act(() => {
      useAuthStore.setState({ accessToken: 'token-b' });
    });

    expect(getToken()).toBe('token-b');
  });

  it('**หมุน token ไม่ตัด socket ทิ้ง**ทั้งที่ยังต่อได้ (event ที่ยิงมาพอดีจะหาย)', async () => {
    const fake = makeFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);

    render(
      <RealtimeProvider>
        <Subscriber onEvent={vi.fn()} />
      </RealtimeProvider>,
    );
    await waitFor(() => expect(connectRealtime).toHaveBeenCalledTimes(1));

    act(() => {
      useAuthStore.setState({ accessToken: 'token-b' });
    });

    expect(connectRealtime).toHaveBeenCalledTimes(1);
    expect(fake.socket.disconnect).not.toHaveBeenCalled();
  });

  it('ออกจากระบบ (ไม่มี token) -> ตัด socket', async () => {
    const fake = makeFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);

    render(
      <RealtimeProvider>
        <Subscriber onEvent={vi.fn()} />
      </RealtimeProvider>,
    );
    await waitFor(() => expect(connectRealtime).toHaveBeenCalledTimes(1));

    act(() => {
      useAuthStore.setState({ accessToken: null });
    });

    expect(fake.socket.disconnect).toHaveBeenCalledTimes(1);
  });

  it('ต่อไม่ติด (token หมดอายุ) -> ขอ token ใหม่ให้ socket.io ลองต่อรอบถัดไป', async () => {
    const fake = makeFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);

    render(
      <RealtimeProvider>
        <Subscriber onEvent={vi.fn()} />
      </RealtimeProvider>,
    );
    await waitFor(() => expect(fake.listenerCount('connect_error')).toBe(1));

    act(() => fake.emit('connect_error', new Error('unauthorized')));

    expect(refreshToken).toHaveBeenCalled();
  });

  it('**server ปฏิเสธ token (`unauthorized`) -> ได้ token ใหม่แล้วสั่ง connect() เอง** (socket.io ไม่ลองต่อให้)', async () => {
    const fake = makeFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);

    render(
      <RealtimeProvider>
        <Subscriber onEvent={vi.fn()} />
      </RealtimeProvider>,
    );
    await waitFor(() => expect(fake.listenerCount('connect_error')).toBe(1));

    act(() => fake.emit('connect_error', new Error('unauthorized')));

    await waitFor(() => expect(fake.socket.connect).toHaveBeenCalledTimes(1));
  });

  it('เน็ตหลุด (error อื่น) -> ไม่ refresh และไม่สั่ง connect() เอง ปล่อยให้ socket.io ลองต่อตามรอบของมัน', async () => {
    const fake = makeFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);

    render(
      <RealtimeProvider>
        <Subscriber onEvent={vi.fn()} />
      </RealtimeProvider>,
    );
    await waitFor(() => expect(fake.listenerCount('connect_error')).toBe(1));

    act(() => fake.emit('connect_error', new Error('websocket error')));

    await Promise.resolve();
    await Promise.resolve();
    expect(refreshToken).not.toHaveBeenCalled();
    expect(fake.socket.connect).not.toHaveBeenCalled();
  });

  it('transport connect_error ซ้ำ ๆ (timeout / payload ไม่ใช่ Error) -> ไม่เรียก refresh เลย', async () => {
    const fake = makeFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);

    render(
      <RealtimeProvider>
        <Subscriber onEvent={vi.fn()} />
      </RealtimeProvider>,
    );
    await waitFor(() => expect(fake.listenerCount('connect_error')).toBe(1));

    act(() => {
      fake.emit('connect_error', new Error('timeout'));
      fake.emit('connect_error', new Error('xhr poll error'));
      fake.emit('connect_error', 'unauthorized');
    });

    await Promise.resolve();
    expect(refreshToken).not.toHaveBeenCalled();
  });

  it('ขอ token ใหม่ไม่สำเร็จ -> ไม่ต่อใหม่ด้วย token เดิมที่ถูกปฏิเสธ', async () => {
    vi.mocked(refreshToken).mockResolvedValue(null);
    const fake = makeFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);

    render(
      <RealtimeProvider>
        <Subscriber onEvent={vi.fn()} />
      </RealtimeProvider>,
    );
    await waitFor(() => expect(fake.listenerCount('connect_error')).toBe(1));

    act(() => fake.emit('connect_error', new Error('unauthorized')));

    await waitFor(() => expect(refreshToken).toHaveBeenCalled());
    await Promise.resolve();
    expect(fake.socket.connect).not.toHaveBeenCalled();
  });

  it('socket ที่ถูกปฏิเสธแล้วเลิกลอง (inactive) -> ต่อใหม่เองเมื่อได้ access token ใหม่จากทางอื่น', async () => {
    vi.mocked(refreshToken).mockResolvedValue(null);
    const fake = makeFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);

    render(
      <RealtimeProvider>
        <Subscriber onEvent={vi.fn()} />
      </RealtimeProvider>,
    );
    await waitFor(() => expect(fake.listenerCount('connect_error')).toBe(1));

    fake.socket.active = false;
    act(() => fake.emit('connect_error', new Error('unauthorized')));
    await waitFor(() => expect(refreshToken).toHaveBeenCalled());
    expect(fake.socket.connect).not.toHaveBeenCalled();

    act(() => {
      useAuthStore.setState({ accessToken: 'token-b' });
    });
    await waitFor(() => expect(fake.socket.connect).toHaveBeenCalledTimes(1));
    expect(connectRealtime).toHaveBeenCalledTimes(1);
  });

  it('token เปลี่ยนระหว่างที่ socket ยังทำงานอยู่ -> ไม่สั่ง connect ซ้ำ', async () => {
    const fake = makeFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);
    render(
      <RealtimeProvider>
        <Subscriber onEvent={vi.fn()} />
      </RealtimeProvider>,
    );
    await waitFor(() => expect(connectRealtime).toHaveBeenCalledTimes(1));
    act(() => {
      useAuthStore.setState({ accessToken: 'token-b' });
    });
    await Promise.resolve();
    expect(fake.socket.connect).not.toHaveBeenCalled();
  });

  it('**`session:revoked` scope account -> ออกจากระบบทันที ไม่ต้องรอ access token หมดอายุ**', async () => {
    const fake = makeFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);

    render(
      <RealtimeProvider>
        <Subscriber onEvent={vi.fn()} />
      </RealtimeProvider>,
    );
    await waitFor(() => expect(fake.listenerCount('session:revoked')).toBe(1));

    act(() => fake.emit('session:revoked', { scope: 'account', deviceId: null }));

    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().notice).toEqual({ key: 'auth.sessionRevoked' });
    expect(resetQueryCache).toHaveBeenCalledTimes(1);
    expect(resetRefreshState).toHaveBeenCalledTimes(1);
  });

  it('session:revoked with code password-changed -> clears with the password-changed notice', async () => {
    const fake = makeFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);

    render(
      <RealtimeProvider>
        <Subscriber onEvent={vi.fn()} />
      </RealtimeProvider>,
    );
    await waitFor(() => expect(fake.listenerCount('session:revoked')).toBe(1));

    act(() => fake.emit('session:revoked', { scope: 'account', reason: 'x', code: 'password-changed' }));

    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().notice).toEqual({ key: 'auth.passwordChanged' });
    expect(resetQueryCache).toHaveBeenCalledTimes(1);
    expect(resetRefreshState).toHaveBeenCalledTimes(1);
  });

  it('**scope device -> เว็บต้องไม่หลุด** (ถอนมือถือที่หาย เว็บที่กำลังใช้อยู่ต้องอยู่ต่อ)', async () => {
    const fake = makeFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);

    render(
      <RealtimeProvider>
        <Subscriber onEvent={vi.fn()} />
      </RealtimeProvider>,
    );
    await waitFor(() => expect(fake.listenerCount('session:revoked')).toBe(1));

    act(() => fake.emit('session:revoked', { scope: 'device', deviceId: 'dev-a' }));

    expect(useAuthStore.getState().accessToken).toBe('token-a');
    expect(useAuthStore.getState().notice).toBeNull();
    expect(resetQueryCache).not.toHaveBeenCalled();
    expect(resetRefreshState).not.toHaveBeenCalled();
  });

  it('removes provider and subscriber listeners before disconnecting on unmount', async () => {
    const fake = makeFakeSocket();
    const onEvent = vi.fn();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);

    const view = render(
      <RealtimeProvider>
        <Subscriber onEvent={onEvent} />
      </RealtimeProvider>,
    );
    await waitFor(() => expect(fake.listenerCount('alert:new')).toBe(1));

    view.unmount();

    expect(fake.listenerCount('alert:new')).toBe(0);
    expect(fake.socket.off).toHaveBeenCalledWith('connect', expect.any(Function));
    expect(fake.socket.off).toHaveBeenCalledWith('disconnect', expect.any(Function));
    expect(fake.socket.disconnect).toHaveBeenCalledTimes(1);
  });

  it('delivers GPS batches without storing them in provider state', async () => {
    const fake = makeFakeSocket();
    const onGps = vi.fn();
    const onRender = vi.fn();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);

    render(
      <RealtimeProvider>
        <Subscriber event="gps:batch" onEvent={onGps} onRender={onRender} />
      </RealtimeProvider>,
    );
    await waitFor(() => expect(fake.listenerCount('gps:batch')).toBe(1));
    act(() => fake.emit('connect'));
    const rendersAfterConnect = onRender.mock.calls.length;

    const batch = { points: [{
      deviceId: '1', lat: 13, lng: 100, speedKph: null, heading: null,
      recordedAt: '2026-11-23T03:00:00.000Z', isValidFix: true,
    }] };
    act(() => fake.emit('gps:batch', batch));

    expect(onGps).toHaveBeenCalledWith(batch);
    expect(onRender).toHaveBeenCalledTimes(rendersAfterConnect);
  });

  it('goes offline again when the socket disconnects', async () => {
    const fake = makeFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);

    render(
      <RealtimeProvider>
        <Subscriber onEvent={vi.fn()} />
      </RealtimeProvider>,
    );
    await waitFor(() => expect(fake.listenerCount('disconnect')).toBe(1));

    act(() => fake.emit('connect'));
    expect(screen.getByLabelText('socket status')).toHaveTextContent('connected');
    act(() => fake.emit('disconnect'));
    expect(screen.getByLabelText('socket status')).toHaveTextContent('offline');
  });

  describe('dropped by the server because the role or its permissions changed', () => {
    afterEach(() => vi.useRealTimers());

    const openThenDrop = (reason: string) => {
      vi.useFakeTimers();
      const fake = makeFakeSocket();
      vi.mocked(connectRealtime).mockReturnValue(fake.socket as never);
      const view = render(
        <RealtimeProvider>
          <Subscriber onEvent={vi.fn()} />
        </RealtimeProvider>,
      );
      act(() => fake.emit('connect'));
      fake.socket.active = false;
      act(() => fake.emit('disconnect', reason));
      return { fake, view };
    };

    it('asks for the current rights within a few seconds and connects again', async () => {
      vi.mocked(refreshSession).mockImplementation(async () => {
        useAuthStore.setState({ accessToken: 'token-b' });
        return { kind: 'ok', token: 'token-b' };
      });
      const { fake } = openThenDrop('io server disconnect');
      expect(refreshSession).not.toHaveBeenCalled();

      await act(() => vi.advanceTimersByTimeAsync(RECONNECT_SPREAD_MS));

      expect(refreshSession).toHaveBeenCalledTimes(1);
      expect(fake.socket.connect).toHaveBeenCalled();
      expect(connectRealtime).toHaveBeenCalledTimes(1);
    });

    it('connects with the token it has when the refresh cannot be reached', async () => {
      vi.mocked(refreshSession).mockResolvedValue({ kind: 'unreachable' });
      const { fake } = openThenDrop('io server disconnect');

      await act(() => vi.advanceTimersByTimeAsync(RECONNECT_SPREAD_MS));

      expect(fake.socket.connect).toHaveBeenCalledTimes(1);
    });

    it.each<RefreshOutcome>([{ kind: 'unauthenticated' }, { kind: 'stale' }, { kind: 'switched' }])(
      'does not connect again when the session is no longer this one ($kind)',
      async (outcome) => {
        vi.mocked(refreshSession).mockResolvedValue(outcome);
        const { fake } = openThenDrop('io server disconnect');

        await act(() => vi.advanceTimersByTimeAsync(RECONNECT_SPREAD_MS));

        expect(fake.socket.connect).not.toHaveBeenCalled();
      },
    );

    it('leaves a lost network to socket.io, which reconnects by itself', async () => {
      openThenDrop('transport close');

      await act(() => vi.advanceTimersByTimeAsync(RECONNECT_SPREAD_MS));

      expect(refreshSession).not.toHaveBeenCalled();
    });

    it('stays disconnected when the page was left while the rights were being asked for', async () => {
      let answer!: (outcome: RefreshOutcome) => void;
      vi.mocked(refreshSession).mockReturnValue(new Promise((resolve) => (answer = resolve)));
      const { fake, view } = openThenDrop('io server disconnect');
      await act(() => vi.advanceTimersByTimeAsync(RECONNECT_SPREAD_MS));
      expect(refreshSession).toHaveBeenCalledTimes(1);

      view.unmount();
      answer({ kind: 'ok', token: 'token-b' });
      await vi.advanceTimersByTimeAsync(0);

      expect(fake.socket.connect).not.toHaveBeenCalled();
    });

    it('does nothing after the page was left or the person signed out', async () => {
      const { view } = openThenDrop('io server disconnect');
      view.unmount();

      await vi.advanceTimersByTimeAsync(RECONNECT_SPREAD_MS);

      expect(refreshSession).not.toHaveBeenCalled();
    });
  });

  it('outside a provider: offline and subscribing is a harmless no-op', () => {
    const onEvent = vi.fn();
    let unsubscribe: (() => void) | undefined;
    function Probe() {
      const realtime = useRealtime();
      unsubscribe = realtime.subscribe('alert:new', onEvent);
      return <output aria-label="socket status">{realtime.connected ? 'connected' : 'offline'}</output>;
    }

    render(<Probe />);

    expect(screen.getByLabelText('socket status')).toHaveTextContent('offline');
    expect(unsubscribe?.()).toBeUndefined();
    expect(connectRealtime).not.toHaveBeenCalled();
    expect(onEvent).not.toHaveBeenCalled();
  });
});

