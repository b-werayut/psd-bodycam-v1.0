import { FileVideo, Play, TriangleAlert, VideoOff } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from '@/components/ui/empty';
import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';
import type { RecordingFile } from '../../streaming/streaming.api';
import { formatDuration } from '../evidenceRange';
import { recordingClock } from '../recordingPresentation';
import type { SegmentsState } from './RecordingSegmentsPanel';

export function RecordingFileList({ state, activeKey, filtered, showDate, onSelect, onRetry }: {
  state: SegmentsState;
  activeKey: string | null;
  filtered: boolean;
  showDate: boolean;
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
      ) : state.kind === 'choose-scope' ? (
        <p className="py-2 text-control text-muted-foreground">{t('evidence.segments.chooseScope')}</p>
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
            <EmptyDescription>{t(filtered ? 'evidence.segments.noMatches' : 'evidence.segments.empty')}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul aria-label={t('evidence.segments.title')} tabIndex={0} className="evidence-file-list flex min-h-0 flex-col gap-2 overflow-y-auto rounded-md p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {files.map((file) => {
            const key = `${file.startAt}|${file.endAt}`;
            return (
              <li key={key} className="min-w-0 shrink-0">
                <button type="button" aria-pressed={activeKey === key} onClick={() => onSelect(file)}
                  aria-label={t('evidence.segment.play', { range: recordingClock(file, language, { includeDate: showDate }) })}
                  className={cn('flex min-h-16 w-full items-center gap-3 rounded-md border border-border px-3 py-2 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none', activeKey === key && 'border-primary bg-accent text-primary')}>
                  <FileVideo aria-hidden="true" className="size-4 shrink-0" />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-control font-medium tabular-nums">{recordingClock(file, language, { includeDate: showDate })}</span>
                    <span className="flex flex-wrap gap-x-2 text-caption text-muted-foreground">
                      <span>{t('evidence.segments.duration', { duration: formatDuration(file.durationSeconds) })}</span>
                      {!filtered || file.workOrder ? <span className="break-all">{file.workOrder?.workOrderNo ?? t('evidence.unlinked')}</span> : null}
                    </span>
                  </span>
                  <Play aria-hidden="true" className="ml-auto size-4 shrink-0" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
