import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { actionToast } from '@/components/ui/action-toast';
import { useLanguage } from '@/i18n/useLanguage';
import { useRealtime } from '@/providers/RealtimeProvider';
import { useAuthStore } from '@/stores/authStore';
import { talkApi } from './talk.api';

export function useTalkOccupancy(liveCodes: string[]) {
  const { t } = useLanguage();
  const userId = useAuthStore((state) => state.user?.id);
  const { connected, subscribe } = useRealtime();
  const enabled = liveCodes.length > 0;
  const codesKey = JSON.stringify([...liveCodes].sort((a, b) => a.localeCompare(b)));
  const { data, refetch, isFetched, isError } = useQuery({
    queryKey: ['talkOccupancy', userId, codesKey],
    queryFn: ({ signal }) => talkApi.occupancy(signal),
    enabled,
    initialData: [],
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: 'always',
    refetchInterval: (query) => connected && query.state.status !== 'error' ? 30_000 : 5_000,
  });

  useEffect(() => {
    if (!enabled) return;
    const refresh = () => { void refetch(); };
    const unsubscribe = subscribe('talk:changed', refresh);
    refresh();
    return unsubscribe;
  }, [enabled, codesKey, userId, connected, subscribe, refetch]);

  const onDeviceBusy = useCallback(() => {
    actionToast.warning(t('talk.alreadyTaken'));
    void refetch();
  }, [refetch, t]);

  const labelFor = (code: string) => {
    if (!enabled) return null;
    if (!isFetched) return t('talk.checking');
    if (isError) return t('talk.checkFailed');
    const call = data.find((item) => item.deviceCode === code);
    if (!call) return null;
    return t(call.connecting ? 'talk.speakerConnecting' : 'talk.speakerActive', {
      name: call.speakerName || t('talk.unknownSpeaker'),
    });
  };
  return { labelFor, onDeviceBusy };
}
