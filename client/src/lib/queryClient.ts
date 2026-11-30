import { QueryClient } from '@tanstack/react-query';

import { isClientError } from './apiError';

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  return !isClientError(error) && failureCount < 2;
}

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: shouldRetryQuery } },
});

export function resetQueryCache(): void {
  void queryClient.cancelQueries();
  queryClient.clear();
}
