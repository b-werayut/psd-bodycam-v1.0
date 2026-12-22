import { useActivationRequests } from './activationQueries';
import { useSetupCodeRequests } from './setupCodeRequestQueries';

export function useOpenUserRequests() {
  const activation = useActivationRequests();
  const setupCode = useSetupCodeRequests();
  const failed = [activation, setupCode].filter((query) => query.isError);

  return {
    count:
      (activation.data?.data.length ?? 0) +
      (activation.data?.awaitingCode.length ?? 0) +
      (setupCode.data?.length ?? 0),
    isPending: activation.isPending || setupCode.isPending,
    isFetching: activation.isFetching || setupCode.isFetching,
    isError: failed.length > 0,
    error: activation.error ?? setupCode.error,
    retry: () => failed.forEach((query) => void query.refetch()),
  };
}
