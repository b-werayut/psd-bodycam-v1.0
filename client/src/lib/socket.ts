import { io, type Socket } from 'socket.io-client';

import type { WireEvents } from './realtimeEvents';
import { realtimeTarget } from './realtimeUrl';

export const REALTIME_UNAUTHORIZED = 'unauthorized';
export const DROPPED_BY_SERVER = 'io server disconnect';
export const RECONNECT_SPREAD_MS = 5_000;

export type RealtimeSocket = Socket<WireEvents, Record<never, never>>;

export function connectRealtime(getToken: () => string | null): RealtimeSocket {
  return io(realtimeTarget(import.meta.env.VITE_API_BASE), {
    auth: (cb: (data: { token: string }) => void) => cb({ token: getToken() ?? '' }),
    transports: ['websocket'],
  });
}
