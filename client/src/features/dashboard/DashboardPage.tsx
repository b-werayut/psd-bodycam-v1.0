import { RefreshCw } from 'lucide-react';

import { AsyncState, PageHeader, StatusStrip } from '@/components/command-center';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useLanguage } from '@/i18n/useLanguage';
import { DISPLAY_TIME_ZONE, LOCALE_TAG } from '@/lib/time';
import { ActiveSessionsPanel } from './components/ActiveSessionsPanel';
import { CameraStatusSummary } from './components/CameraStatusSummary';
import { TopCamerasPanel } from './components/TopCamerasPanel';
import { UsageHistoryPanel } from './components/UsageHistoryPanel';
import { WorkOrdersTodayPanel } from './components/WorkOrdersTodayPanel';
import { useDashboardOverview } from './useDashboardOverview';

export function DashboardPage() {
  const { t, language } = useLanguage();
  const query = useDashboardOverview();
  const data = query.data;

  const updatedAt = data
    ? new Intl.DateTimeFormat(LOCALE_TAG[language], {
        timeZone: DISPLAY_TIME_ZONE,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }).format(new Date(data.generatedAt))
    : null;

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6">
      <PageHeader
        title={t('dashboard.title')}
        meta={updatedAt ? t('dashboard.updatedAt', { time: updatedAt }) : undefined}
        actions={
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            aria-disabled={query.isFetching}
            onClick={() => {
              if (!query.isFetching) void query.refetch();
            }}
          >
            <RefreshCw
              aria-hidden="true"
              className={cn('size-4', query.isFetching && 'animate-spin motion-reduce:animate-none')}
            />
            {t('dashboard.refresh')}
          </Button>
        }
      />

      {data ? (
        <>
          {query.isError ? <StatusStrip tone="warning">{t('dashboard.stale')}</StatusStrip> : null}
          <CameraStatusSummary cameras={data.cameras} inUse={data.activeSessions.length} />
          <div className="grid items-start gap-4 md:grid-cols-2">
            <ActiveSessionsPanel sessions={data.activeSessions} />
            <WorkOrdersTodayPanel workOrders={data.workOrders} />
            <UsageHistoryPanel days={data.usage.days} />
            <TopCamerasPanel cameras={data.usage.topCameras} />
          </div>
        </>
      ) : (
        <AsyncState
          state={query.isError ? 'error' : 'loading'}
          loadingLabel={t('dashboard.loading')}
          emptyTitle={t('dashboard.loading')}
          filteredEmptyTitle={t('dashboard.loading')}
          errorTitle={t('dashboard.errorTitle')}
          errorDescription={t('dashboard.errorDescription')}
          retryLabel={t('dashboard.retry')}
          onRetry={() => void query.refetch()}
        />
      )}
    </div>
  );
}
