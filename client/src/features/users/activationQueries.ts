import { useQuery } from '@tanstack/react-query';

import { usePermission } from '@/lib/usePermission';
import { usersApi } from './users.api';

export const ACTIVATION_REQUESTS_KEY = ['activation-requests'] as const;

export const ACTIVATION_REQUESTS_REFETCH_MS = 60_000;

export function useActivationRequests() {
  const canManage = usePermission('users:manage');
  return useQuery({
    queryKey: ACTIVATION_REQUESTS_KEY,
    queryFn: usersApi.activationRequests,
    enabled: canManage,
    refetchInterval: ACTIVATION_REQUESTS_REFETCH_MS,
  });
}
