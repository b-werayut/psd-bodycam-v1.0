import { Check, ClipboardList, TriangleAlert, VideoOff } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { LoadingSkeleton } from '@/components/command-center/LoadingSkeleton';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from '@/components/ui/empty';
import { useLanguage } from '@/i18n/useLanguage';
import { formatDateTime } from '@/lib/time';
import { cn } from '@/lib/utils';
import type { RecordingFile } from '../../streaming/streaming.api';
import type { WorkOrderRow } from '../../work-orders/workOrders.api';
import { segmentWorkOrders } from '../evidenceWorkOrders';
import { recordingClock } from '../recordingPresentation';
import { RecordingInterval } from './RecordingInterval';
import type { SegmentsState } from './RecordingSegmentsPanel';

export function RecordingFileList({ state, needsDate = false, activeKey, workOrders, selectedWorkOrderId, onSelect, onSelectWorkOrder, onRetry }: {
  state: SegmentsState;
  needsDate?: boolean;
  activeKey: string | null;
  workOrders: readonly WorkOrderRow[] | null;
  selectedWorkOrderId: string | null;
  onSelect: (file: RecordingFile) => void;
  onSelectWorkOrder: (id: string) => void;
  onRetry: () => void;
}) {
  const { t, language } = useLanguage();
  const files = state.kind === 'ready' ? state.files : [];

  return (
    <section aria-labelledby="evidence-files-title" className="evidence-file-panel flex min-h-0 min-w-0 flex-col gap-2">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 id="evidence-files-title" className="text-control font-semibold text-ink">{t('evidence.segments.title')}</h2>
        {state.kind === 'ready' ? (
          <span className="text-caption tabular-nums text-muted-foreground">{t('evidence.segments.count', { count: files.length })}</span>
        ) : null}
      </header>
      {state.kind === 'idle' ? (
        <p className="text-caption text-muted-foreground">{t(needsDate ? 'evidence.pickDay' : 'evidence.pickCamera')}</p>
      ) : state.kind === 'loading' ? (
        <LoadingSkeleton loadingLabel={t('evidence.searching')} className="p-0" />
      ) : state.kind === 'error' ? (
        <Alert variant="destructive" feedbackScope="operational">
          <TriangleAlert aria-hidden="true" />
          <div>
            <p className="font-medium">{t('evidence.error.search')}</p>
            <AlertDescription>{state.message}</AlertDescription>
            <Button type="button" variant="outline" size="sm" className="mt-3" onClick={onRetry}>{t('evidence.error.retry')}</Button>
          </div>
        </Alert>
      ) : files.length === 0 ? (
        <Empty className="gap-2 p-2 md:p-2">
          <EmptyHeader>
            <EmptyMedia><VideoOff aria-hidden="true" className="size-5 text-muted-foreground" /></EmptyMedia>
            <EmptyDescription>{t('evidence.segments.empty')}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul aria-label={t('evidence.segments.title')} tabIndex={0} className="evidence-file-list -mx-4 min-h-0 border-t border-border lg:overflow-y-auto focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring">
          {files.map((file, index) => {
            const key = `${file.startAt}|${file.endAt}`;
            const orders = workOrders ? segmentWorkOrders(file, workOrders) : null;
            return (
              <li key={key} className={cn('flex min-w-0 flex-col border-b border-border transition-colors last:border-b-0 motion-reduce:transition-none', activeKey === key ? 'bg-accent' : 'hover:bg-surface-hover')}>
                <button type="button" aria-pressed={activeKey === key} onClick={() => onSelect(file)}
                  aria-label={t('evidence.segment.select', { range: recordingClock(file, language, { includeDate: true }) })}
                  aria-describedby={orders ? `evidence-segment-jobs-${index}` : undefined}
                  className={cn('flex w-full min-w-0 items-start justify-between gap-2 px-4 pt-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', orders ? 'pb-0.5' : 'pb-2.5')}>
                  <RecordingInterval range={file} durationSeconds={file.durationSeconds} />
                  {activeKey === key
                    ? <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-link" />
                    : null}
                </button>
                {orders ? (
                  <div id={`evidence-segment-jobs-${index}`} className="flex min-w-0 flex-col gap-1 px-4 pb-2.5">
                    {orders.length ? orders.map((order) => (
                        <Button key={order.id} type="button" variant={selectedWorkOrderId === order.id ? 'secondary' : 'ghost'}
                          aria-label={t('evidence.workOrder.selectPeriod', { no: order.workOrderNo, range: recordingClock(order, language, { includeDate: true }) })}
                          aria-pressed={selectedWorkOrderId === order.id} onClick={() => onSelectWorkOrder(order.id)}
                          title={`${order.title.trim() || t('evidence.workOrder.untitled')} · ${formatDateTime(order.startAt, language, { seconds: true })} – ${formatDateTime(order.endAt, language, { seconds: true })}`}
                          className="-mx-2 h-auto w-[calc(100%+1rem)] items-start justify-start whitespace-normal px-2 py-1.5 text-left font-normal">
                          <ClipboardList aria-hidden="true" className="mt-px size-4 text-muted-foreground" />
                          <span className="flex min-w-0 flex-1 flex-wrap gap-x-2 text-caption">
                            <span className="font-medium text-link [overflow-wrap:anywhere]">{order.workOrderNo}</span>
                            <span className="tabular-nums text-muted-foreground">{recordingClock(order, language)}</span>
                          </span>
                        </Button>
                    )) : <p className="text-caption text-muted-foreground">{t('evidence.workOrder.outside')}</p>}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
