import { AsyncState, PageHeader, StatusStrip } from '@/components/command-center';
import { useLanguage } from '@/i18n/useLanguage';
import { ActiveSessionsPanel } from './components/ActiveSessionsPanel';
import { CameraStatusSummary } from './components/CameraStatusSummary';
import { TopCamerasPanel } from './components/TopCamerasPanel';
import { UsageHistoryPanel } from './components/UsageHistoryPanel';
import { WorkOrdersTodayPanel } from './components/WorkOrdersTodayPanel';
import { useDashboardOverview } from './useDashboardOverview';

export function DashboardPage() {
  const { t } = useLanguage();
  const query = useDashboardOverview();
  const data = query.data;

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6">
      <PageHeader
        title={t('dashboard.title')}
        description={t('dashboard.description')}
      />

      {data ? (
        <>
          {query.isError ? <StatusStrip tone="warning">{t('dashboard.stale')}</StatusStrip> : null}
          <CameraStatusSummary cameras={data.cameras} inUse={data.activeSessions.length} />
          <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <UsageHistoryPanel days={data.usage.days} />
            <div className="grid min-w-0 content-start gap-4">
              <ActiveSessionsPanel sessions={data.activeSessions} />
              <WorkOrdersTodayPanel workOrders={data.workOrders} />
            </div>
            <div className="min-w-0 lg:col-span-2">
              <TopCamerasPanel cameras={data.usage.topCameras} />
            </div>
          </div>
        </>
      ) : (
        <AsyncState
          state={query.isError ? 'error' : 'loading'}
          loadingLabel={t('dashboard.loading')}
          loadingVariant="dashboard"
          emptyTitle={t('dashboard.loading')}
          filteredEmptyTitle={t('dashboard.loading')}
          errorTitle={t('dashboard.errorTitle')}
          errorDescription={t('dashboard.errorDescription')}
          retryLabel={t('dashboard.retry')}
        />
      )}
    </div>
  );
}
