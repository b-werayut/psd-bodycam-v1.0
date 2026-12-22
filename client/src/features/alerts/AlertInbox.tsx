import { ArrowRight, Bell, Camera, Clock, KeyRound, Smartphone, X, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

import { AsyncState } from '@/components/command-center/AsyncState';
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
import './alerts.css';

const INBOX_LIMIT = 5;

type AlertInboxProps = {
  titleId: string;
  onClose: () => void;
};

export function AlertInbox({ titleId, onClose }: AlertInboxProps) {
  const { t } = useLanguage();

  return (
    <>
      <header className="flex shrink-0 items-center gap-2 border-b border-border py-2 pl-4 pr-2">
        <Bell aria-hidden="true" className="size-[18px] shrink-0 text-link" strokeWidth={1.75} />
        <h2 id={titleId} className="min-w-0 flex-1 text-base font-semibold text-ink">
          {t('alerts.inbox.title')}
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('common.close')}
          className="shrink-0 text-muted-foreground"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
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
  badge: string;
  occurredAt?: string;
  title: string;
  message: string;
  chipIcon: LucideIcon;
  chip: string | null;
};

function InboxCard({
  to,
  onNavigate,
  icon: Icon,
  tone,
  badge,
  occurredAt,
  title,
  message,
  chipIcon: ChipIcon,
  chip,
}: InboxCardProps) {
  const { language } = useLanguage();
  const surface = tone ? SEVERITY_SURFACE[tone] : 'bg-accent text-accent-foreground';

  return (
    <li className="alert-inbox-row">
      <Link
        viewTransition
        to={to}
        onClick={onNavigate}
        className="flex min-w-0 gap-3 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none"
      >
        <span
          data-severity={tone}
          className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', surface)}
        >
          <Icon aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col items-start">
          <span className="flex h-6 w-full items-center justify-between gap-3">
            <span
              data-severity={tone}
              className={cn('min-w-0 truncate rounded-md px-2 py-0.5 text-caption font-semibold', surface)}
            >
              {badge}
            </span>
            {occurredAt ? (
              <time
                dateTime={occurredAt}
                className="flex shrink-0 items-center gap-1 text-caption tabular-nums text-muted-foreground"
              >
                <Clock aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
                {formatDateTime(occurredAt, language)}
              </time>
            ) : null}
          </span>
          <span title={title} className="mt-1 line-clamp-2 w-full text-control font-semibold text-ink [overflow-wrap:anywhere]">
            {title}
          </span>
          {message ? (
            <span className="mt-0.5 line-clamp-2 w-full text-caption text-muted-foreground [overflow-wrap:anywhere]">
              {message}
            </span>
          ) : null}
          {chip ? (
            <span className="mt-1.5 inline-flex max-w-full items-center gap-1.5 rounded-md bg-accent px-2 py-0.5 text-caption font-medium text-accent-foreground">
              <ChipIcon aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.75} />
              <span className="truncate">{chip}</span>
            </span>
          ) : null}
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
      badge={t('alerts.inbox.requests', { count })}
      title={t(title, { count })}
      message={t(description)}
      chipIcon={ArrowRight}
      chip={t(goLabel)}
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
      badge={t(SEVERITY_LABEL[tone])}
      occurredAt={alert.occurredAt}
      title={alert.title}
      message={alert.message}
      chipIcon={Camera}
      chip={alert.device ? alertCameraText(alert.device, t) : null}
    />
  );
}

function InboxSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="divide-y divide-border">
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex gap-3 px-4 py-3">
          <Skeleton className="size-9 shrink-0 rounded-lg" />
          <div className="flex flex-1 flex-col">
            <Skeleton className="h-6 w-20" />
            <Skeleton className="mt-1 h-5 w-3/5" />
            <Skeleton className="mt-0.5 h-9 w-full" />
            <Skeleton className="mt-1.5 h-[22px] w-2/5" />
          </div>
        </div>
      ))}
    </div>
  );
}
