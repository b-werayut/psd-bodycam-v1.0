import { useQuery } from '@tanstack/react-query';

import { usePermission } from '@/lib/usePermission';
import { alertsApi, type AlertStatus } from './alerts.api';

export const ALERTS_KEY = ['alerts'] as const;

export const ALERT_COUNTS_REFETCH_MS = 60_000;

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
