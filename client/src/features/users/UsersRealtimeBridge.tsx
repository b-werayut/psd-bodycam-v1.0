import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { useRealtime } from '@/providers/RealtimeProvider';
import { ACTIVATION_REQUESTS_KEY } from './components/ActivationRequestsPanel';

const DEBOUNCE_MS = 500;

export function UsersRealtimeBridge(): null {
  const { subscribe } = useRealtime();
  const queryClient = useQueryClient();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = subscribe('users:activation-requested', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ['users'] });
        void queryClient.invalidateQueries({ queryKey: ACTIVATION_REQUESTS_KEY });
      }, DEBOUNCE_MS);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [subscribe, queryClient]);

  return null;
}
