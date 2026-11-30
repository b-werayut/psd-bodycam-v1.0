import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { useRealtime } from '@/providers/RealtimeProvider';
import { dashboardApi } from './dashboard.api';

const REFETCH_MS = 60_000;
const DEBOUNCE_MS = 2_000;
const JITTER_MS = 2_000;
const EVENTS = ['session:opened', 'session:closed', 'workorder:changed'] as const;

export function useDashboardOverview() {
  const { subscribe } = useRealtime();
  const queryClient = useQueryClient();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onEvent = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void queryClient.invalidateQueries({
          queryKey: ['dashboard', 'overview'],
          refetchType: document.visibilityState === 'hidden' ? 'none' : 'active',
        });
      }, DEBOUNCE_MS + Math.random() * JITTER_MS);
    };
    const offs = EVENTS.map((event) => subscribe(event, onEvent));
    return () => {
      offs.forEach((off) => off());
      clearTimeout(timer);
    };
  }, [subscribe, queryClient]);

  return useQuery({
    queryKey: ['dashboard', 'overview'],
    queryFn: dashboardApi.overview,
    refetchInterval: REFETCH_MS,
  });
}
