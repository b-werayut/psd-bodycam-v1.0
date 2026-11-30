import { io, Socket } from 'socket.io-client';

import { realtimeTarget } from './realtimeUrl';

export const REALTIME_UNAUTHORIZED = 'unauthorized';

export function connectRealtime(getToken: () => string | null): Socket {
  return io(realtimeTarget(import.meta.env.VITE_API_BASE as string | undefined), {
    auth: (cb: (data: { token: string }) => void) => cb({ token: getToken() ?? '' }),
    transports: ['websocket'],
  });
}
