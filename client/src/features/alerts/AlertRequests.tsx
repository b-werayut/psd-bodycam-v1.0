import { AsyncState } from '@/components/command-center/AsyncState';
import { ActivationNotices } from '@/features/users/components/ActivationNotices';
import { SetupCodeRequestNotices } from '@/features/users/components/SetupCodeRequestNotices';
import { useOpenUserRequests } from '@/features/users/useOpenUserRequests';
import { useLanguage } from '@/i18n/useLanguage';
import { queryErrorDescription } from '@/lib/queryErrorCopy';

export function AlertRequests() {
  const { t } = useLanguage();
  const requests = useOpenUserRequests();
  const asyncCopy = {
    loadingLabel: t('alerts.requests.loading'),
    emptyTitle: t('users.requests.empty'),
    filteredEmptyTitle: t('users.requests.empty'),
    errorTitle: t('alerts.requests.loadFailed'),
    errorDescription: queryErrorDescription(requests.error, t),
    retryLabel: t('alerts.retry'),
  };

  return (
    <>
      {requests.isError ? (
        <AsyncState state="error" {...asyncCopy} className="m-3 w-auto" onRetry={requests.retry} />
      ) : null}
      {requests.count > 0 ? (
        <div className="divide-y divide-border [overflow-wrap:anywhere]">
          <ActivationNotices />
          <SetupCodeRequestNotices />
        </div>
      ) : !requests.isError ? (
        <AsyncState
          state={requests.isPending ? 'loading' : 'empty'}
          {...asyncCopy}
          loadingVariant="table"
          className={requests.isPending ? 'p-4' : ''}
        />
      ) : null}
    </>
  );
}
