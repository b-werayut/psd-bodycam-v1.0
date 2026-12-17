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
import { ActivationNotices } from '@/features/users/components/ActivationNotices';
import { SetupCodeRequestNotices } from '@/features/users/components/SetupCodeRequestNotices';
import { apiErrorOf } from '@/lib/apiError';
import { queryErrorDescription } from '@/lib/queryErrorCopy';
import { AlertListItem } from './AlertListItem';
import { ALERTS_KEY, alertListKey, useAlertCounts } from './alertQueries';
import { alertsApi, type AlertAction, type AlertCounts, type AlertRow, type AlertStatus } from './alerts.api';
import { parseAlertStatus, parsePage } from './alertView';

const PAGE_SIZE = 20;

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
  const status = parseAlertStatus(params.get('status'));
  const page = parsePage(params.get('page'));
  const tab = TABS[status];
  const counts = useAlertCounts();

  const query = useQuery({
    queryKey: alertListKey(status, page),
    queryFn: () => alertsApi.list({ status, page, pageSize: PAGE_SIZE }),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === status ? previous : undefined,
  });

  const rows = query.data?.data ?? [];
  const total = query.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const beyondLastPage =
    Boolean(query.data) && !query.isPlaceholderData && total > 0 && page > pageCount;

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

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4">
      <PageHeader title={t('alerts.title')} />

      <ActivationNotices />
      <SetupCodeRequestNotices />

      <Tabs value={String(status)} onValueChange={setStatus} className="max-w-full">
        <div className="max-w-full overflow-x-auto">
          <TabsList aria-label={t('alerts.tabs')}>
            {Object.values(TABS).map((item) => {
              const count = item.count && counts.data ? counts.data[item.count] : undefined;
              return (
                <TabsTrigger key={item.status} value={String(item.status)} className="gap-2">
                  <span>{t(item.labelKey)}</span>{' '}
                  {count !== undefined ? (
                    <span className="min-w-5 rounded-full bg-muted px-1.5 text-center text-xs font-semibold tabular-nums text-muted-foreground">
                      {count}
                    </span>
                  ) : null}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </div>
      </Tabs>

      <section
        aria-label={t(tab.labelKey)}
        aria-busy={query.isFetching}
        className="overflow-hidden rounded-xl border border-border bg-card"
      >
        {query.isPending || beyondLastPage ? (
          <AlertListSkeleton label={t('alerts.loading')} />
        ) : query.isLoadingError ? (
          <AsyncState state="error" {...asyncCopy} onRetry={() => void query.refetch()} />
        ) : rows.length === 0 ? (
          <AsyncState state="empty" {...asyncCopy} />
        ) : (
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
        )}
      </section>

      {!query.isPending && !query.isLoadingError && pageCount > 1 ? (
        <div className="flex justify-end">
          <DataPagination
            page={page}
            pageCount={pageCount}
            label={t('alerts.pagination')}
            onPageChange={setPage}
            disabled={query.isFetching}
          />
        </div>
      ) : null}

      {confirm.dialog}
    </div>
  );
}

function AlertListSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="divide-y divide-border">
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex gap-3 px-4 py-3">
          <Skeleton className="size-8 shrink-0 rounded-lg" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}
