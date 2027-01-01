import { ArrowRight, Camera, KeyRound, Smartphone, X, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { AsyncState } from '@/components/command-center/AsyncState';
import { ToolButton } from '@/components/command-center/ToolButton';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useActivationRequests } from '@/features/users/activationQueries';
import { useSetupCodeRequests } from '@/features/users/setupCodeRequestQueries';
import { USERS_REQUESTS_PATH } from '@/features/users/usersTab';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { queryErrorDescription } from '@/lib/queryErrorCopy';
import { formatDateTime } from '@/lib/time';
import { cn } from '@/lib/utils';
import { ALERT_REQUESTS_PATH, NEW_ALERTS_PATH, useLatestNewAlerts } from './alertQueries';
import type { AlertRow } from './alerts.api';
import { SEVERITY_ICON, SEVERITY_LABEL, SEVERITY_SURFACE } from './alertSeverity';
import { alertCameraText, severityTone, type SeverityTone } from './alertView';

const INBOX_LIMIT = 5;

type AlertInboxProps = {
  titleId: string;
  onClose: () => void;
};

export function AlertInbox({ titleId, onClose }: AlertInboxProps) {
  const { t } = useLanguage();

  return (
    <>
      <header className="flex shrink-0 items-center gap-2 border-b border-border py-1.5 pl-4 pr-1.5">
        <h2 id={titleId} className="min-w-0 flex-1 text-control font-semibold text-ink">
          {t('alerts.inbox.title')}
        </h2>
        <ToolButton type="button" aria-label={t('common.close')} onClick={onClose}>
          <X aria-hidden="true" />
        </ToolButton>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <InboxContent onNavigate={onClose} />
      </div>

      <footer className="shrink-0 border-t border-border p-1.5">
        <Button asChild variant="ghost" className="w-full text-link hover:text-link">
          <Link viewTransition to={NEW_ALERTS_PATH} onClick={onClose}>
            {t('alerts.inbox.viewAll')}
          </Link>
        </Button>
      </footer>
    </>
  );
}

function InboxContent({ onNavigate }: { onNavigate: () => void }) {
  const { t } = useLanguage();
  const query = useLatestNewAlerts();
  const activation = useActivationRequests();
  const setupCode = useSetupCodeRequests();
  const alerts = (query.data?.data ?? []).slice(0, INBOX_LIMIT);

  const requestRows: RequestRowProps[] = [
    {
      icon: Smartphone,
      title: 'users.activation.pendingNoticeTitle',
      description: 'users.activation.pendingNoticeDescription',
      goLabel: 'users.activation.goApprove',
      count: activation.data?.data.length ?? 0,
      to: USERS_REQUESTS_PATH,
      onNavigate,
    },
    {
      icon: Smartphone,
      title: 'users.activation.resentNoticeTitle',
      description: 'users.activation.resentNoticeDescription',
      goLabel: 'alerts.inbox.viewDetail',
      count: activation.data?.awaitingCode.length ?? 0,
      to: ALERT_REQUESTS_PATH,
      onNavigate,
    },
    {
      icon: KeyRound,
      title: 'users.setupRequest.noticeTitle',
      description: 'users.setupRequest.noticeDescription',
      goLabel: 'users.setupRequest.goUsers',
      count: setupCode.data?.length ?? 0,
      to: USERS_REQUESTS_PATH,
      onNavigate,
    },
  ];
  const requests = requestRows.filter(({ count }) => count > 0);

  const asyncCopy = {
    loadingLabel: t('alerts.loading'),
    emptyTitle: t('alerts.empty.new'),
    filteredEmptyTitle: t('alerts.empty.new'),
    errorTitle: t('alerts.loadFailed'),
    errorDescription: queryErrorDescription(query.error, t),
    retryLabel: t('alerts.retry'),
  };

  return (
    <>
      {requests.length > 0 || alerts.length > 0 ? (
        <ul className="divide-y divide-border">
          {requests.map((request) => (
            <RequestRow key={request.title} {...request} />
          ))}
          {alerts.map((alert) => (
            <InboxAlertRow key={alert.id} alert={alert} onNavigate={onNavigate} />
          ))}
        </ul>
      ) : null}
      {query.isPending ? (
        <InboxSkeleton label={t('alerts.loading')} />
      ) : query.isLoadingError ? (
        <AsyncState state="error" {...asyncCopy} className="m-3 w-auto" onRetry={() => void query.refetch()} />
      ) : alerts.length === 0 && requests.length === 0 ? (
        <AsyncState state="empty" {...asyncCopy} />
      ) : null}
    </>
  );
}

type InboxCardProps = {
  to: string;
  onNavigate: () => void;
  icon: LucideIcon;
  tone?: SeverityTone;
  label: string;
  occurredAt?: string;
  title: string;
  message: string;
  detail: ReactNode;
};

function InboxCard({
  to,
  onNavigate,
  icon: Icon,
  tone,
  label,
  occurredAt,
  title,
  message,
  detail,
}: InboxCardProps) {
  const { language } = useLanguage();

  return (
    <li>
      <Link
        viewTransition
        to={to}
        onClick={onNavigate}
        className="flex min-w-0 gap-3 px-4 py-3 transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none"
      >
        <span
          data-severity={tone}
          className={cn(
            'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg',
            tone ? SEVERITY_SURFACE[tone] : 'bg-accent text-accent-foreground',
          )}
        >
          <Icon aria-hidden="true" className="size-4" />
        </span>
        <span className="min-w-0 flex-1 text-caption text-muted-foreground [overflow-wrap:anywhere]">
          <span className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate font-medium">{label}</span>
            {occurredAt ? (
              <time dateTime={occurredAt} className="shrink-0 tabular-nums">
                {formatDateTime(occurredAt, language)}
              </time>
            ) : null}
          </span>
          <span title={title} className="line-clamp-2 text-control font-semibold text-ink">
            {title}
          </span>
          {message ? <span className="line-clamp-2">{message}</span> : null}
          {detail}
        </span>
      </Link>
    </li>
  );
}

type RequestRowProps = {
  icon: LucideIcon;
  title: TranslationKey;
  description: TranslationKey;
  goLabel: TranslationKey;
  count: number;
  to: string;
  onNavigate: () => void;
};

function RequestRow({ icon, title, description, goLabel, count, to, onNavigate }: RequestRowProps) {
  const { t } = useLanguage();
  return (
    <InboxCard
      to={to}
      onNavigate={onNavigate}
      icon={icon}
      label={t('alerts.inbox.requests', { count })}
      title={t(title, { count })}
      message={t(description)}
      detail={
        <span className="mt-1 flex items-center gap-1 font-medium text-link">
          {t(goLabel)}
          <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
        </span>
      }
    />
  );
}

function InboxAlertRow({ alert, onNavigate }: { alert: AlertRow; onNavigate: () => void }) {
  const { t } = useLanguage();
  const tone = severityTone(alert.severity);
  return (
    <InboxCard
      to={NEW_ALERTS_PATH}
      onNavigate={onNavigate}
      icon={SEVERITY_ICON[tone]}
      tone={tone}
      label={t(SEVERITY_LABEL[tone])}
      occurredAt={alert.occurredAt}
      title={alert.title}
      message={alert.message}
      detail={alert.device ? (
        <span className="mt-1 flex items-center gap-1.5 text-foreground">
          <Camera aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate" title={alertCameraText(alert.device, t)}>{alertCameraText(alert.device, t)}</span>
        </span>
      ) : null}
    />
  );
}

function InboxSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="divide-y divide-border">
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex gap-3 px-4 py-3">
          <Skeleton className="mt-0.5 size-8 shrink-0 rounded-lg" />
          <div className="flex flex-1 flex-col gap-1.5 py-0.5">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-3.5 w-2/5" />
          </div>
        </div>
      ))}
    </div>
  );
}
