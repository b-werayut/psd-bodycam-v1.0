import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Socket } from 'socket.io-client';

import { connectRealtime, REALTIME_UNAUTHORIZED } from '@/lib/socket';
import { refreshToken, resetRefreshState } from '@/lib/apiClient';
import { resetQueryCache } from '@/lib/queryClient';
import { shouldSignOutWeb } from '@/features/auth/sessionRevoked';
import { useAuthStore } from '@/stores/authStore';

export type RealtimeSubscribe = <T = unknown>(
  event: string,
  listener: (payload: T) => void,
) => () => void;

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
  const [socket, setSocket] = useState<Socket | null>(null);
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

  const subscribe = useCallback<RealtimeSubscribe>(
    (event, listener) => {
      if (!socket) return () => undefined;
      socket.on(event, listener);
      return () => {
        socket.off(event, listener);
      };
    },
    [socket],
  );

  const value = useMemo(
    () => ({ connected, subscribe }),
    [connected, subscribe],
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeContextValue {
  return useContext(RealtimeContext);
}
