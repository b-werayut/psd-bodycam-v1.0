import { useQuery } from '@tanstack/react-query';

import { usePermission } from '@/lib/usePermission';
import { usersApi } from './users.api';

export const SETUP_CODE_REQUESTS_KEY = ['setup-code-requests'] as const;

export const SETUP_CODE_REQUESTS_REFETCH_MS = 60_000;

export function useSetupCodeRequests() {
  const canManage = usePermission('users:manage');
  return useQuery({
    queryKey: SETUP_CODE_REQUESTS_KEY,
    queryFn: usersApi.setupCodeRequests,
    enabled: canManage,
    refetchInterval: SETUP_CODE_REQUESTS_REFETCH_MS,
  });
}
