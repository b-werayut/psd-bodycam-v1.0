import { Link } from 'react-router-dom';

import { DataPanel } from '@/components/command-center';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/i18n/useLanguage';
import { formatDateTime } from '@/lib/time';
import { usePermission } from '@/lib/usePermission';
import { USERS_REQUESTS_PATH } from '../usersTab';
import { useSetupCodeRequests } from '../setupCodeRequestQueries';

export function SetupCodeRequestNotices() {
  const canManage = usePermission('users:manage');
  return canManage ? <SetupCodeRequestNoticeList /> : null;
}

function SetupCodeRequestNoticeList() {
  const { t, language } = useLanguage();
  const query = useSetupCodeRequests();
  const requests = query.data ?? [];
  if (requests.length === 0) return null;

  return (
    <DataPanel
      className="rounded-none border-0"
      title={t('users.setupRequest.noticeTitle', { count: requests.length })}
      description={t('users.setupRequest.noticeDescription')}
      contentClassName="p-0"
      actions={
        <Button asChild variant="outline" className="min-h-11">
          <Link viewTransition to={USERS_REQUESTS_PATH}>
            {t('users.setupRequest.goUsers')}
          </Link>
        </Button>
      }
    >
      <ul className="divide-y divide-border">
        {requests.map((request) => (
          <li key={request.userId} className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5">
            <span className="font-medium">{request.displayName || request.username}</span>
            <span className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">
              <span className="nwl-mono">{request.username}</span>
              <span>{request.roleName}</span>
              <span>{formatDateTime(request.requestedAt, language)}</span>
            </span>
          </li>
        ))}
      </ul>
    </DataPanel>
  );
}
