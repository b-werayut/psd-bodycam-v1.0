import { AsyncState, PageHeader, StatusStrip } from '@/components/command-center';
import { useLanguage } from '@/i18n/useLanguage';
import { ActiveSessionsPanel } from './components/ActiveSessionsPanel';
import { CameraStatusSummary } from './components/CameraStatusSummary';
import { TopCamerasPanel } from './components/TopCamerasPanel';
import { UsageHistoryPanel } from './components/UsageHistoryPanel';
import { UsageSummary } from './components/UsageSummary';
import { WorkOrdersTodayPanel } from './components/WorkOrdersTodayPanel';
import { useDashboardOverview } from './useDashboardOverview';

export function DashboardPage() {
  const { t } = useLanguage();
  const query = useDashboardOverview();
  const data = query.data;

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 xl:gap-5">
      <PageHeader
        title={t('dashboard.title')}
        description={t('dashboard.description')}
      />

      {data ? (
        <>
          {query.isError ? <StatusStrip tone="warning">{t('dashboard.stale')}</StatusStrip> : null}
          <CameraStatusSummary cameras={data.cameras} inUse={data.activeSessions.length} />
          <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:gap-5">
            <ActiveSessionsPanel sessions={data.activeSessions} />
            <WorkOrdersTodayPanel workOrders={data.workOrders} />
            <UsageHistoryPanel days={data.usage.days} />
            <TopCamerasPanel cameras={data.usage.topCameras} />
          </div>
          <UsageSummary usage={data.usage} />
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
