import { Check, FileVideo, TriangleAlert, VideoOff } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from '@/components/ui/empty';
import { useLanguage } from '@/i18n/useLanguage';
import { formatDateTime } from '@/lib/time';
import { cn } from '@/lib/utils';
import type { RecordingFile } from '../../streaming/streaming.api';
import type { WorkOrderRow } from '../../work-orders/workOrders.api';
import { formatDuration } from '../evidenceRange';
import { segmentWorkOrders } from '../evidenceWorkOrders';
import { recordingClock } from '../recordingPresentation';
import { RecordingInterval } from './RecordingInterval';
import type { SegmentsState } from './RecordingSegmentsPanel';

export function RecordingFileList({ state, activeKey, workOrders, onSelect, onRetry }: {
  state: SegmentsState;
  activeKey: string | null;
  workOrders: readonly WorkOrderRow[] | null;
  onSelect: (file: RecordingFile) => void;
  onRetry: () => void;
}) {
  const { t, language } = useLanguage();
  const files = state.kind === 'ready' ? state.files : [];

  return (
    <section aria-labelledby="evidence-files-title" className="evidence-file-panel evidence-inspector-section flex min-h-0 min-w-0 flex-col gap-3">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 id="evidence-files-title" className="text-control font-semibold">{t('evidence.segments.title')}</h2>
        {state.kind === 'ready' ? (
          <span className="text-caption text-muted-foreground">{t('evidence.segments.count', { count: files.length })}</span>
        ) : null}
      </header>
      {state.kind === 'idle' ? (
        <p className="py-2 text-caption text-muted-foreground">{t('evidence.segments.idle')}</p>
      ) : state.kind === 'loading' ? (
        <p role="status" className="py-2 text-caption text-muted-foreground">{t('evidence.searching')}</p>
      ) : state.kind === 'error' ? (
        <Alert variant="destructive" feedbackScope="operational">
          <TriangleAlert aria-hidden="true" />
          <div>
            <p className="font-medium">{t('evidence.error.search')}</p>
            <AlertDescription>{state.message}</AlertDescription>
            <Button type="button" variant="outline" size="sm" className="mt-3 min-h-11" onClick={onRetry}>{t('evidence.error.retry')}</Button>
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
        <ul aria-label={t('evidence.segments.title')} tabIndex={0} className="evidence-file-list flex min-h-0 flex-col gap-2 overflow-y-auto rounded-md p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {files.map((file, index) => {
            const key = `${file.startAt}|${file.endAt}`;
            const orders = workOrders ? segmentWorkOrders(file, workOrders) : null;
            return (
              <li key={key} className="min-w-0 shrink-0">
                <button type="button" aria-pressed={activeKey === key} onClick={() => onSelect(file)}
                  aria-label={t('evidence.segment.select', { range: recordingClock(file, language, { includeDate: true }) })}
                  aria-describedby={orders ? `evidence-segment-jobs-${index}` : undefined}
                  className={cn('flex w-full min-w-0 flex-col gap-3 rounded-lg border border-border p-3 text-left transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none', activeKey === key && 'border-primary bg-accent')}>
                  <span className="flex w-full min-w-0 items-start justify-between gap-2">
                    <span className="flex min-w-0 flex-col gap-1">
                      <RecordingInterval range={file} />
                      <span className="text-caption tabular-nums text-muted-foreground">
                        {t('evidence.segments.duration', { duration: formatDuration(file.durationSeconds) })}
                      </span>
                    </span>
                    {activeKey === key
                      ? <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
                      : <FileVideo aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                  </span>
                  {orders ? (
                    <span id={`evidence-segment-jobs-${index}`} className="flex w-full min-w-0 flex-col gap-3 border-t border-border/70 pt-3">
                      {orders.length ? orders.map((order) => (
                        <span key={order.id} className="flex min-w-0 flex-col gap-1">
                          <span className="text-control font-medium [overflow-wrap:anywhere]">{order.title.trim() || t('evidence.workOrder.untitled')}</span>
                          <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-caption text-muted-foreground">
                            <span className="font-medium [overflow-wrap:anywhere]">{order.workOrderNo}</span>
                            <span title={`${formatDateTime(order.startAt, language, { seconds: true })} – ${formatDateTime(order.endAt, language, { seconds: true })}`}
                              className="tabular-nums">{recordingClock(order, language)}</span>
                          </span>
                        </span>
                      )) : <span className="text-caption text-muted-foreground">{t('evidence.workOrder.outside')}</span>}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
