import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { createRealtimeSubscribe, type RealtimeSubscribe } from '@/lib/realtimeEvents';
import { connectRealtime, REALTIME_UNAUTHORIZED, type RealtimeSocket } from '@/lib/socket';
import { refreshToken, resetRefreshState } from '@/lib/apiClient';
import { resetQueryCache } from '@/lib/queryClient';
import { shouldSignOutWeb } from '@/features/auth/sessionRevoked';
import { useAuthStore } from '@/stores/authStore';

export type RealtimeContextValue = {
  connected: boolean;
  subscribe: RealtimeSubscribe;
};

const idleSubscribe: RealtimeSubscribe = () => () => undefined;
const RealtimeContext = createContext<RealtimeContextValue>({
  connected: false,
  subscribe: idleSubscribe,
});

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const hasToken = Boolean(useAuthStore((state) => state.accessToken));
  const mobileOnly = useAuthStore((state) => state.user?.roleCode === 'TEAM_LEADER');
  const enabled = hasToken && !mobileOnly;
  const [socket, setSocket] = useState<RealtimeSocket | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setSocket(null);
      setConnected(false);
      return;
    }

    const nextSocket = connectRealtime(() => useAuthStore.getState().accessToken);
    let disposed = false;
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    const onConnectError = (err: unknown) => {
      const rejected = err instanceof Error && err.message === REALTIME_UNAUTHORIZED;
      if (!rejected) return;
      void refreshToken().then((token) => {
        if (token && !disposed) nextSocket.connect();
      });
    };
    const onSessionRevoked = (payload: unknown) => {
      if (!shouldSignOutWeb(payload)) return;
      resetQueryCache();
      resetRefreshState();
      useAuthStore.getState().clear({ key: 'auth.sessionRevoked' });
    };

    nextSocket.on('connect', onConnect);
    nextSocket.on('disconnect', onDisconnect);
    nextSocket.on('connect_error', onConnectError);
    nextSocket.on('session:revoked', onSessionRevoked);
    setSocket(nextSocket);
    setConnected(nextSocket.connected);

    return () => {
      disposed = true;
      nextSocket.off('connect', onConnect);
      nextSocket.off('disconnect', onDisconnect);
      nextSocket.off('connect_error', onConnectError);
      nextSocket.off('session:revoked', onSessionRevoked);
      nextSocket.disconnect();
    };
  }, [enabled]);

  const accessToken = useAuthStore((state) => state.accessToken);
  useEffect(() => {
    if (socket && accessToken && !socket.active) socket.connect();
  }, [accessToken, socket]);

  const subscribe = useMemo(() => socket ? createRealtimeSubscribe(socket) : idleSubscribe, [socket]);

  const value = useMemo(
    () => ({ connected, subscribe }),
    [connected, subscribe],
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeContextValue {
  return useContext(RealtimeContext);
}
