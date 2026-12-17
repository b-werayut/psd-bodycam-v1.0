import { Link } from 'react-router-dom';

import { DataPanel } from '@/components/command-center';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/i18n/useLanguage';
import { formatDateTime } from '@/lib/time';
import { usePermission } from '@/lib/usePermission';
import { USERS_REQUESTS_PATH } from '../usersTab';
import { useActivationRequests } from '../activationQueries';
import type { ActivationRequest } from '../users.api';

export function ActivationNotices() {
  const canManage = usePermission('users:manage');
  return canManage ? <ActivationNoticeList /> : null;
}

function ActivationNoticeList() {
  const { t } = useLanguage();
  const query = useActivationRequests();
  const pending = query.data?.data ?? [];
  const resent = query.data?.awaitingCode ?? [];
  if (pending.length === 0 && resent.length === 0) return null;

  return (
    <section aria-label={t('users.activation.notices')} className="flex flex-col gap-4">
      {pending.length > 0 ? (
        <DataPanel
          title={t('users.activation.pendingNoticeTitle', { count: pending.length })}
          description={t('users.activation.pendingNoticeDescription')}
          contentClassName="p-0"
          actions={
            <Button asChild variant="outline" className="min-h-11">
              <Link viewTransition to={USERS_REQUESTS_PATH}>
                {t('users.activation.goApprove')}
              </Link>
            </Button>
          }
        >
          <RequesterList requests={pending} />
        </DataPanel>
      ) : null}
      {resent.length > 0 ? (
        <DataPanel
          title={t('users.activation.resentNoticeTitle', { count: resent.length })}
          description={t('users.activation.resentNoticeDescription')}
          contentClassName="p-0"
        >
          <RequesterList requests={resent} />
        </DataPanel>
      ) : null}
    </section>
  );
}

function RequesterList({ requests }: { requests: ActivationRequest[] }) {
  const { t, language } = useLanguage();
  return (
    <ul className="divide-y divide-border">
      {requests.map((request) => (
        <li key={request.id} className="flex min-w-0 flex-col gap-1 px-4 py-3">
          <span className="font-medium">{request.displayName}</span>
          <span className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">
            <span>
              {t('users.activation.employeeCode')}{' '}
              <span className="nwl-mono">{request.employeeCode ?? '—'}</span>
            </span>
            <span>
              {t('users.activation.device')} <span>{request.deviceName ?? '—'}</span>
            </span>
            <span>{formatDateTime(request.createdAt, language)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
