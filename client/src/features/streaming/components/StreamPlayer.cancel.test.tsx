import type { ReactNode } from 'react';
import { deviceCodeSchema } from '@/lib/deviceIdentity';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { useAuthStore } from '@/stores/authStore';
import { streamingApi, type LiveSession } from '../streaming.api';
import { StreamPlayer } from './StreamPlayer';

const gate = vi.hoisted(() => {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open: () => open(), constructed: vi.fn() };
});

vi.mock('hls.js', async () => {
  await gate.opened;
  class FakeHls {
    static Events = { ERROR: 'hlsError', MANIFEST_PARSED: 'manifestParsed' };
    static isSupported = () => true;
    constructor() {
      gate.constructed();
    }
  }
  return { default: FakeHls };
});

vi.mock('@/providers/RealtimeProvider', () => ({ useRealtime: () => ({ connected: true, subscribe: () => () => undefined }) }));

vi.mock('../streaming.api', async (original) => ({
  ...await original<typeof import('../streaming.api')>(),
  streamingApi: { startLive: vi.fn(), startPlayback: vi.fn(), stopLive: vi.fn(), mySessions: vi.fn() },
}));

const SESSION: LiveSession = {
  sessionToken: 'tok-cancel',
  protocol: 1,
  device: { id: '1', deviceCode: '1000027', deviceName: 'Bodytest' },
  channel: 1,
  playbackUrl: '/api/streams/tok-cancel/playlist.m3u8',
  idleTimeoutSeconds: 300,
};

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>{children}</LanguageProvider>
    </QueryClientProvider>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('StreamPlayer closed while hls.js is still loading', () => {
  it('does not create a player for a screen that is already gone', async () => {
    window.localStorage.setItem('bodycam.language', 'th');
    useAuthStore.setState({ accessToken: 'access-1' });
    vi.stubGlobal('MediaSource', class {});
    vi.mocked(streamingApi.startLive).mockResolvedValue(SESSION);
    vi.mocked(streamingApi.stopLive).mockResolvedValue({ success: true });
    vi.mocked(streamingApi.mySessions).mockResolvedValue({ data: [], limit: 4 });

    const { unmount } = render(<StreamPlayer device={{ deviceCode: deviceCodeSchema.parse('1000027'), deviceName: 'Bodytest' }} />, { wrapper });
    await screen.findByLabelText('ภาพสดจากกล้อง');
    unmount();

    await act(async () => {
      gate.open();
      await gate.opened;
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(gate.constructed).not.toHaveBeenCalled();
    expect(streamingApi.stopLive).toHaveBeenCalledWith(SESSION.sessionToken);
  });
});
