import { api, API_BASE } from '@/lib/apiClient';
import { useAuthStore } from '@/stores/authStore';

export const TALK_CLOSE_CODE = {
  NORMAL: 1000,
  NETWORK: 1006,
  FRAME: 1008,
  MAX_DURATION: 4001,
  IDLE: 4002,
  VENDOR_ENDED: 4003,
  STOPPED: 4004,
  VENDOR_ERROR: 4005,
  POLICY: 4006,
  TICKET: 4401,
} as const;

export const TALK_START_TIMEOUT_MS = 35_000;

export type TalkStartResponse = {
  talkSessionId: string;
  wsUrl: string;
  uplinkSampleRate: number;
  downlinkSampleRate: number;
  frameMs: number;
  maxSeconds: number;
};

export type TalkStopResponse = {
  talkSessionId: string;
  status: number;
  endReason: number | null;
  durationSeconds: number | null;
};

export const talkApi = {
  start: (streamSessionToken: string) =>
    api
      .post<TalkStartResponse>(
        '/talk/sessions',
        { streamSessionToken },
        { timeout: TALK_START_TIMEOUT_MS },
      )
      .then((r) => r.data),
  stop: (talkSessionId: string) =>
    api.post<TalkStopResponse>(`/talk/sessions/${talkSessionId}/stop`).then((r) => r.data),
  stopOnUnload: (talkSessionId: string): void => {
    const token = useAuthStore.getState().accessToken;
    void fetch(`${api.defaults.baseURL ?? '/api'}/talk/sessions/${talkSessionId}/stop`, {
      method: 'POST',
      keepalive: true,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }).catch(() => undefined);
  },
};

function parseAbsoluteUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

export function talkWsUrlFor(
  wsUrl: string,
  apiBase: string | undefined = API_BASE,
  page: Pick<Location, 'protocol' | 'host'> = window.location,
): string {
  const base = (apiBase ?? '').trim();
  const source = (base && !base.startsWith('/') ? parseAbsoluteUrl(base) : null) ?? page;
  return `${source.protocol === 'https:' ? 'wss:' : 'ws:'}//${source.host}${wsUrl}`;
}

export function openTalkSocket(wsUrl: string): WebSocket {
  const socket = new WebSocket(talkWsUrlFor(wsUrl));
  socket.binaryType = 'arraybuffer';
  return socket;
}
