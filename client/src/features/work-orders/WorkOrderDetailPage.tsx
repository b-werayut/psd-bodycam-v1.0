import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';

import { AsyncState, PageHeader } from '@/components/command-center';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { queryErrorDescription } from '@/lib/queryErrorCopy';
import { WorkOrderDetailContent, WorkOrderDetailStatus } from './WorkOrderDetailContent';
import { useWorkOrderDetail } from './useWorkOrderDetail';
import { useWorkOrderLiveWatch } from './useWorkOrderLiveWatch';
import { workWindowText } from './workOrderView';

export function WorkOrderDetailPage() {
  const { t, language } = useLanguage();
  const { id = '' } = useParams();
  const query = useWorkOrderDetail(id);
  const { onWatch, liveDialog } = useWorkOrderLiveWatch();
  const asyncCopy = {
    loadingLabel: t('common.loading'), emptyTitle: t('workOrders.detail.notFound'),
    filteredEmptyTitle: t('workOrders.detail.notFound'), errorTitle: t('common.loadFailed'), retryLabel: t('common.retry'),
  };
  const backLink = <Button asChild variant="outline">
    <Link viewTransition to="/work-orders"><ArrowLeft aria-hidden="true" />{t('workOrders.detail.back')}</Link>
  </Button>;
  const body = (): ReactNode => {
    if (query.isSuccess) {
      const wo = query.data;
      const window = workWindowText(wo, language);
      return <>
        <PageHeader title={`${wo.workOrderNo} · ${wo.title}`} description={t(window.key, window.params)}
          meta={<WorkOrderDetailStatus workOrder={wo} />} actions={backLink} />
        <WorkOrderDetailContent workOrder={wo} onWatch={onWatch} />
      </>;
    }
    const missing = query.isError && apiErrorOf(query.error, t).status === 404;
    return <>
      <PageHeader title={t('workOrders.title')} actions={backLink} meta={query.isPending ? (
        <div aria-hidden="true" className="flex h-11 flex-col justify-around">
          <Skeleton className="h-3 w-56" /><Skeleton className="h-3 w-24" />
        </div>
      ) : null} />
      {query.isPending ? <AsyncState state="loading" loadingVariant="detail" {...asyncCopy} className="p-0" /> : (
        <AsyncState state={missing ? 'empty' : 'error'} framed {...asyncCopy}
          emptyDescription={t('workOrders.detail.notFoundHint')} errorDescription={queryErrorDescription(query.error, t)}
          onRetry={() => void query.refetch()} />
      )}
    </>;
  };
  return <>
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4">{body()}</div>
    {liveDialog}
  </>;
}
