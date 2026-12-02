import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { actionToast } from '@/components/ui/action-toast';
import { useLanguage } from '@/i18n/useLanguage';
import { useAppNavigate } from '@/lib/useAppNavigate';
import { useRealtime } from '@/providers/RealtimeProvider';
import { ALERTS_KEY } from './alertQueries';

const CHANGED_DEBOUNCE_MS = 500;

type AlertNewPayload = { title?: unknown; message?: unknown };

const text = (value: unknown) => (typeof value === 'string' ? value : '');

export function AlertRealtimeBridge(): null {
  const { connected, subscribe } = useRealtime();
  const queryClient = useQueryClient();
  const navigate = useAppNavigate();
  const { t } = useLanguage();
  const wasConnected = useRef(connected);

  useEffect(() => {
    if (connected && !wasConnected.current) void queryClient.invalidateQueries({ queryKey: ALERTS_KEY });
    wasConnected.current = connected;
  }, [connected, queryClient]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const offNew = subscribe<AlertNewPayload>('alert:new', (payload) => {
      actionToast.alert(text(payload?.title), text(payload?.message) || undefined, {
        label: t('alerts.toast.view'),
        onClick: () => navigate('/notifications?status=1'),
      });
      void queryClient.invalidateQueries({ queryKey: ALERTS_KEY });
    });
    const offChanged = subscribe('alert:changed', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ALERTS_KEY });
      }, CHANGED_DEBOUNCE_MS);
    });
    return () => {
      offNew();
      offChanged();
      clearTimeout(timer);
    };
  }, [subscribe, queryClient, navigate, t]);

  return null;
}
