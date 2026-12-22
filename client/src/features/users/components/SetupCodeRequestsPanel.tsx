import { useMutation, useQueryClient } from '@tanstack/react-query';

import { DataPanel } from '@/components/command-center';
import { actionToast } from '@/components/ui/action-toast';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { formatDateTime } from '@/lib/time';
import { usePermission } from '@/lib/usePermission';
import { SETUP_CODE_REQUESTS_KEY, useSetupCodeRequests } from '../setupCodeRequestQueries';
import { usersApi, type SetupCodeRequest } from '../users.api';

export type SetupCodeTarget = { id: string; username: string };

type Props = { issuing: boolean; onIssue: (target: SetupCodeTarget) => void };

export function SetupCodeRequestsPanel(props: Props) {
  const canManage = usePermission('users:manage');
  return canManage ? <SetupCodeRequestsList {...props} /> : null;
}

function SetupCodeRequestsList({ issuing, onIssue }: Props) {
  const { t, language } = useLanguage();
  const qc = useQueryClient();
  const { ask, dialog } = useConfirm();

  const query = useSetupCodeRequests();

  const dismiss = useMutation({
    mutationFn: (request: SetupCodeRequest) => usersApi.dismissSetupCodeRequest(request.userId),
    onSuccess: (_result, request) => {
      actionToast.success(t('users.setupRequest.dismissedToast'), t('users.toastBody', { name: request.username }));
    },
    onError: (error) => {
      actionToast.error(t('users.setupRequest.failed'), apiErrorOf(error, t).message);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: SETUP_CODE_REQUESTS_KEY });
      void qc.invalidateQueries({ queryKey: ['users'] });
    },
  });

  const requests = query.data ?? [];
  if (requests.length === 0) return dialog;

  return (
    <>
      <DataPanel
        title={t('users.setupRequest.title', { count: requests.length })}
        description={t('users.setupRequest.description')}
        contentClassName="p-0"
      >
        <ul className="divide-y divide-border">
          {requests.map((request) => (
            <li key={request.userId} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 flex-col gap-1 [overflow-wrap:anywhere]">
                <span className="font-semibold text-ink">{request.displayName || request.username}</span>
                <span className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">
                  <span className="nwl-mono">{request.username}</span>
                  <span>{request.roleName}</span>
                  <span>{formatDateTime(request.requestedAt, language)}</span>
                </span>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2 max-sm:[&>button]:flex-1">
                <Button
                  variant="outline"
                  className="whitespace-normal px-3"
                  disabled={dismiss.isPending || issuing}
                  aria-label={t('users.setupRequest.dismiss', { name: request.username })}
                  onClick={() =>
                    ask({
                      title: t('users.setupRequest.dismissConfirmTitle'),
                      description: t('users.setupRequest.dismissConfirmBody', { name: request.username }),
                      confirmLabel: t('users.setupRequest.dismissShort'),
                      onConfirm: () => dismiss.mutate(request),
                    })
                  }
                >
                  {t('users.setupRequest.dismissShort')}
                </Button>
                <Button
                  className="whitespace-normal px-3"
                  disabled={dismiss.isPending || issuing}
                  aria-label={t('users.setup.issue', { name: request.username })}
                  onClick={() => onIssue({ id: request.userId, username: request.username })}
                >
                  {t('users.setup.issueConfirmLabel')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </DataPanel>
      {dialog}
    </>
  );
}
