import { z } from 'zod';

import { api, API_BASE } from '@/lib/apiClient';
import { deviceCodeSchema } from '@/lib/deviceIdentity';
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

const occupancySchema = z.array(z.object({
  deviceCode: deviceCodeSchema,
  speakerName: z.string(),
  connecting: z.boolean(),
}));

const talkStartSchema = z.object({
  talkSessionId: z.string().min(1),
  wsUrl: z.string().startsWith('/api/talk/ws?'),
  uplinkSampleRate: z.number().positive(),
  downlinkSampleRate: z.number().positive(),
  frameMs: z.number().positive(),
  maxSeconds: z.number().int().positive(),
});

const talkStopSchema = z.object({
  talkSessionId: z.string().min(1),
  status: z.number().int(),
  endReason: z.number().int().nullable(),
  durationSeconds: z.number().nonnegative().nullable(),
});

export type TalkStartResponse = z.infer<typeof talkStartSchema>;
export type TalkStopResponse = z.infer<typeof talkStopSchema>;

export const talkApi = {
  occupancy: (signal: AbortSignal) =>
    api.get<unknown>('/talk/occupancy', { signal }).then(({ data }) => occupancySchema.parse(data)),
  start: (streamSessionToken: string) =>
    api
      .post<unknown>(
        '/talk/sessions',
        { streamSessionToken },
        { timeout: TALK_START_TIMEOUT_MS },
      )
      .then(({ data }) => talkStartSchema.parse(data)),
  stop: (talkSessionId: string) =>
    api.post<unknown>(`/talk/sessions/${talkSessionId}/stop`).then(({ data }) => talkStopSchema.parse(data)),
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
  apiBase: string = API_BASE,
  page: Pick<Location, 'protocol' | 'host'> = window.location,
): string {
  const base = apiBase.trim();
  const source = (base && !base.startsWith('/') ? parseAbsoluteUrl(base) : null) ?? page;
  return `${source.protocol === 'https:' ? 'wss:' : 'ws:'}//${source.host}${wsUrl}`;
}

export function openTalkSocket(wsUrl: string): WebSocket {
  const socket = new WebSocket(talkWsUrlFor(wsUrl));
  socket.binaryType = 'arraybuffer';
  return socket;
}
