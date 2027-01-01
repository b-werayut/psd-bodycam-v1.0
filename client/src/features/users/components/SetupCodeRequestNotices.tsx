import { Link } from 'react-router-dom';

import { DataPanel } from '@/components/command-center';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/i18n/useLanguage';
import { formatDateTime } from '@/lib/time';
import { usePermission } from '@/lib/usePermission';
import { USERS_REQUESTS_PATH } from '../usersTab';
import { useSetupCodeRequests } from '../setupCodeRequestQueries';
import { RequestRow } from './RequestRow';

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
        <Button asChild variant="outline">
          <Link viewTransition to={USERS_REQUESTS_PATH}>
            {t('users.setupRequest.goUsers')}
          </Link>
        </Button>
      }
    >
      <ul className="divide-y divide-border">
        {requests.map((request) => (
          <RequestRow
            key={request.userId}
            name={request.displayName || request.username}
            details={
              <>
                <span className="nwl-mono">{request.username}</span>
                <span>{request.roleName}</span>
                <span>{formatDateTime(request.requestedAt, language)}</span>
              </>
            }
          />
        ))}
      </ul>
    </DataPanel>
  );
}
