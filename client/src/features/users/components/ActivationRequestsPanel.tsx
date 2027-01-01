import { useMutation, useQueryClient } from '@tanstack/react-query';

import { DataPanel } from '@/components/command-center';
import { actionToast } from '@/components/ui/action-toast';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { formatDateTime } from '@/lib/time';
import { usePermission } from '@/lib/usePermission';
import { ACTIVATION_REQUESTS_KEY, useActivationRequests } from '../activationQueries';
import { usersApi, type ActivationRequest } from '../users.api';
import { RequestRow } from './RequestRow';

type Decision = 'approve' | 'reject';

export function ActivationRequestsPanel() {
  const canManage = usePermission('users:manage');
  return canManage ? <ActivationRequestsList /> : null;
}

function ActivationRequestsList() {
  const { t, language } = useLanguage();
  const qc = useQueryClient();
  const { ask, dialog } = useConfirm();

  const query = useActivationRequests();

  const decide = useMutation({
    mutationFn: ({ request, decision }: { request: ActivationRequest; decision: Decision }) =>
      decision === 'approve' ? usersApi.approveActivation(request.id) : usersApi.rejectActivation(request.id),
    onSuccess: (_result, { request, decision }) => {
      actionToast.success(
        t(decision === 'approve' ? 'users.activation.approvedToast' : 'users.activation.rejectedToast'),
        t('users.toastBody', { name: request.displayName }),
      );
    },
    onError: (error) => {
      actionToast.error(t('users.activation.failed'), apiErrorOf(error, t).message);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ACTIVATION_REQUESTS_KEY });
      void qc.invalidateQueries({ queryKey: ['users'] });
    },
  });

  const requests = query.data?.data ?? [];
  if (requests.length === 0) return dialog;

  return (
    <>
      <DataPanel
        title={t('users.activation.title', { count: requests.length })}
        description={t('users.activation.description')}
        contentClassName="p-0"
      >
        <ul className="divide-y divide-border">
          {requests.map((request) => (
            <RequestRow
              key={request.id}
              name={request.displayName}
              details={
                <>
                  <span>
                    {t('users.activation.employeeCode')}{' '}
                    <span className="nwl-mono">{request.employeeCode ?? '—'}</span>
                  </span>
                  <span>
                    {t('users.activation.phone')}{' '}
                    <span className="nwl-mono">{request.phoneMasked ?? '—'}</span>
                  </span>
                  <span>
                    {t('users.activation.device')} <span>{request.deviceName ?? '—'}</span>
                  </span>
                  <span>{formatDateTime(request.createdAt, language)}</span>
                </>
              }
              actions={
                <>
                  <Button
                    variant="outline"
                    className="whitespace-normal"
                    disabled={decide.isPending}
                    aria-label={t('users.activation.reject', { name: request.displayName })}
                    onClick={() =>
                      ask({
                        title: t('users.activation.rejectConfirmTitle'),
                        description: t('users.activation.rejectConfirmBody', { name: request.displayName }),
                        confirmLabel: t('users.activation.rejectConfirmLabel'),
                        tone: 'destructive',
                        onConfirm: () => decide.mutate({ request, decision: 'reject' }),
                      })
                    }
                  >
                    {t('users.activation.rejectShort')}
                  </Button>
                  <Button
                    className="whitespace-normal"
                    disabled={decide.isPending}
                    aria-label={t('users.activation.approve', { name: request.displayName })}
                    onClick={() => decide.mutate({ request, decision: 'approve' })}
                  >
                    {t('users.activation.approveShort')}
                  </Button>
                </>
              }
            />
          ))}
        </ul>
      </DataPanel>
      {dialog}
    </>
  );
}
