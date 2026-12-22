import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { AsyncState } from '@/components/command-center/AsyncState';
import { DataPagination } from '@/components/command-center/DataPagination';
import { PageHeader } from '@/components/command-center/PageHeader';
import { actionToast } from '@/components/ui/action-toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { useOpenUserRequests } from '@/features/users/useOpenUserRequests';
import { apiErrorOf } from '@/lib/apiError';
import { queryErrorDescription } from '@/lib/queryErrorCopy';
import { usePermission } from '@/lib/usePermission';
import { AlertListItem } from './AlertListItem';
import { AlertRequests } from './AlertRequests';
import { ALERT_PAGE_SIZE, ALERTS_KEY, alertListKey, useAlertCounts } from './alertQueries';
import { alertsApi, type AlertAction, type AlertCounts, type AlertRow, type AlertStatus } from './alerts.api';
import { parseAlertView, parsePage } from './alertView';
import './alerts.css';

type AlertTab = {
  status: AlertStatus;
  labelKey: TranslationKey;
  emptyKey: TranslationKey;
  count?: keyof AlertCounts;
};

const TABS: Record<AlertStatus, AlertTab> = {
  1: { status: 1, labelKey: 'alerts.tab.new', emptyKey: 'alerts.empty.new', count: 'new' },
  2: { status: 2, labelKey: 'alerts.tab.acknowledged', emptyKey: 'alerts.empty.acknowledged', count: 'acknowledged' },
  3: { status: 3, labelKey: 'alerts.tab.resolved', emptyKey: 'alerts.empty.resolved' },
};

const SUCCESS_KEY: Readonly<Record<AlertAction, TranslationKey>> = {
  acknowledge: 'alerts.toast.acknowledged',
  resolve: 'alerts.toast.resolved',
};

const SEND: Readonly<Record<AlertAction, (id: string) => Promise<AlertRow>>> = {
  acknowledge: (id) => alertsApi.acknowledge(id),
  resolve: (id) => alertsApi.resolve(id),
};

export function AlertsPage() {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const canManageUsers = usePermission('users:manage');
  const view = parseAlertView(params.get('status'), canManageUsers);
  const showRequests = view === 'requests';
  const status = showRequests ? 1 : view;
  const page = parsePage(params.get('page'));
  const tab = TABS[status];
  const counts = useAlertCounts();
  const requests = useOpenUserRequests();

  const query = useQuery({
    queryKey: alertListKey(status, page),
    queryFn: () => alertsApi.list({ status, page, pageSize: ALERT_PAGE_SIZE }),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === status ? previous : undefined,
    enabled: !showRequests,
  });

  const listed = showRequests ? undefined : query.data;
  const rows = listed?.data ?? [];
  const total = listed?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / ALERT_PAGE_SIZE));
  const beyondLastPage =
    !query.isPlaceholderData && total > 0 && page > pageCount;

  useEffect(() => {
    if (!beyondLastPage) return;
    setParams(
      (prev) => {
        const copy = new URLSearchParams(prev);
        copy.set('page', String(pageCount));
        return copy;
      },
      { replace: true },
    );
  }, [beyondLastPage, pageCount, setParams]);

  const setStatus = (value: string) => {
    setParams((prev) => {
      const copy = new URLSearchParams(prev);
      copy.set('status', value);
      copy.delete('page');
      return copy;
    });
  };

  const setPage = (next: number) => {
    setParams((prev) => {
      const copy = new URLSearchParams(prev);
      if (next > 1) copy.set('page', String(next));
      else copy.delete('page');
      return copy;
    });
  };

  const inFlight = useRef(new Set<string>());
  const [busy, setBusy] = useState<Readonly<Record<string, AlertAction>>>({});

  const run = async (alert: AlertRow, action: AlertAction) => {
    if (inFlight.current.has(alert.id)) return;
    inFlight.current.add(alert.id);
    setBusy((prev) => ({ ...prev, [alert.id]: action }));
    try {
      await SEND[action](alert.id);
      actionToast.success(t(SUCCESS_KEY[action]));
    } catch (error) {
      actionToast.error(t('alerts.toast.failed'), apiErrorOf(error, t).message);
    } finally {
      inFlight.current.delete(alert.id);
      setBusy((prev) => {
        const next = { ...prev };
        delete next[alert.id];
        return next;
      });
      void queryClient.invalidateQueries({ queryKey: ALERTS_KEY });
    }
  };

  const askResolve = (alert: AlertRow) => {
    confirm.ask({
      title: t('alerts.confirm.title'),
      description: (
        <>
          <strong className="block break-words font-semibold text-foreground">{alert.title}</strong>
          <span className="mt-1 block">{t('alerts.confirm.description')}</span>
        </>
      ),
      confirmLabel: t('alerts.action.resolve'),
      cancelLabel: t('alerts.confirm.cancel'),
      tone: 'destructive',
      onConfirm: () => void run(alert, 'resolve'),
    });
  };

  const asyncCopy = {
    loadingLabel: t('alerts.loading'),
    emptyTitle: t(tab.emptyKey),
    filteredEmptyTitle: t(tab.emptyKey),
    errorTitle: t('alerts.loadFailed'),
    errorDescription: queryErrorDescription(query.error, t),
    retryLabel: t('alerts.retry'),
  };

  const hasActions = rows.some((alert) => alert.availableActions.length > 0);
  const showSummary = rows.length > 0 && !query.isPlaceholderData && !beyondLastPage;
  const offset = (page - 1) * ALERT_PAGE_SIZE;

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[1600px] flex-col gap-3">
      <PageHeader title={t('alerts.title')} description={t('alerts.description')} />

      <section
        aria-label={t(showRequests ? 'alerts.tab.requests' : tab.labelKey)}
        aria-busy={showRequests ? requests.isFetching : query.isFetching}
        className="alert-directory overflow-hidden rounded-xl border border-border bg-card"
        data-has-actions={hasActions}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3 sm:px-4">
          <Tabs value={String(view)} onValueChange={setStatus} className="min-w-0 max-sm:w-full">
            <TabsList aria-label={t('alerts.tabs')} className="flex flex-wrap">
              {Object.values(TABS).map((item) => {
                const count = item.count && counts.data ? counts.data[item.count] : undefined;
                return (
                  <TabsTrigger key={item.status} value={String(item.status)} className="group flex-auto gap-1.5">
                    <span>{t(item.labelKey)}</span>{' '}
                    {count !== undefined ? (
                      <span className="min-w-5 rounded-full bg-card/60 px-1.5 text-center text-xs font-semibold tabular-nums text-muted-foreground group-data-[state=active]:bg-accent group-data-[state=active]:text-ink">
                        {count}
                      </span>
                    ) : null}
                  </TabsTrigger>
                );
              })}
              {canManageUsers ? (
                <TabsTrigger value="requests" className="flex-auto gap-1.5">
                  <span>{t('alerts.tab.requests')}</span>{' '}
                  {requests.count > 0 ? (
                    <span className="min-w-5 rounded-full bg-destructive px-1.5 text-center text-xs font-semibold tabular-nums text-destructive-foreground">
                      {requests.count}
                    </span>
                  ) : null}
                </TabsTrigger>
              ) : null}
            </TabsList>
          </Tabs>
          {showSummary ? (
            <p className="text-caption tabular-nums text-muted-foreground" aria-live="polite">
              {t('alerts.summary', { from: offset + 1, to: offset + rows.length, total })}
            </p>
          ) : null}
        </div>

        {showRequests ? (
          <AlertRequests />
        ) : query.isPending || beyondLastPage ? (
          <AlertListSkeleton label={t('alerts.loading')} />
        ) : query.isLoadingError ? (
          <AsyncState state="error" {...asyncCopy} onRetry={() => void query.refetch()} />
        ) : rows.length === 0 ? (
          <AsyncState state="empty" {...asyncCopy} />
        ) : (
          <>
            <div aria-hidden="true" className="alert-columns border-b border-border bg-muted text-caption font-semibold text-ink">
              <span>{t('alerts.column.severity')}</span>
              <span>{t('alerts.column.event')}</span>
              <span>{t('alerts.column.source')}</span>
              {hasActions ? <span className="text-right">{t('alerts.column.actions')}</span> : null}
            </div>
            <ul className="divide-y divide-border">
              {rows.map((alert) => (
                <AlertListItem
                  key={alert.id}
                  alert={alert}
                  busy={busy[alert.id] ?? null}
                  onAcknowledge={() => void run(alert, 'acknowledge')}
                  onResolve={() => askResolve(alert)}
                />
              ))}
            </ul>
          </>
        )}

        {!query.isLoadingError && pageCount > 1 ? (
          <footer className="flex justify-end border-t border-border bg-muted/20 px-4 py-2.5">
            <DataPagination
              page={page}
              pageCount={pageCount}
              label={t('alerts.pagination')}
              onPageChange={setPage}
              disabled={query.isFetching}
            />
          </footer>
        ) : null}
      </section>

      {confirm.dialog}
    </div>
  );
}

function AlertListSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="divide-y divide-border">
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((row) => (
        <div key={row} className="alert-row">
          <Skeleton className="h-6 w-20 rounded-md" />
          <div className="alert-event flex flex-col gap-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-full" />
          </div>
          <Skeleton className="alert-source h-4 w-2/3" />
        </div>
      ))}
    </div>
  );
}
