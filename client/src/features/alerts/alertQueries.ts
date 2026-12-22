import { useQuery } from '@tanstack/react-query';

import { usePermission } from '@/lib/usePermission';
import { alertsApi, type AlertStatus } from './alerts.api';

export const ALERTS_KEY = ['alerts'] as const;

export const ALERT_COUNTS_REFETCH_MS = 60_000;

export const ALERT_PAGE_SIZE = 20;

export const NEW_ALERTS_PATH = '/notifications?status=1';

export const ALERT_REQUESTS_PATH = '/notifications?status=requests';

export const alertListKey = (status: AlertStatus, page: number) => ['alerts', 'list', status, page] as const;

export function useAlertCounts() {
  const canView = usePermission('alerts:view');
  return useQuery({
    queryKey: ['alerts', 'counts'],
    queryFn: alertsApi.counts,
    enabled: canView,
    refetchInterval: ALERT_COUNTS_REFETCH_MS,
  });
}

export function useLatestNewAlerts() {
  return useQuery({
    queryKey: alertListKey(1, 1),
    queryFn: () => alertsApi.list({ status: 1, page: 1, pageSize: ALERT_PAGE_SIZE }),
    refetchOnMount: 'always',
  });
}
