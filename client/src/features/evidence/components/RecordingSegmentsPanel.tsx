import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';
import { bangkokDateOf } from '@/features/tracking-history/historyRange';
import { formatDayMonth, formatTime } from '@/lib/time';
import type { RecordingFile } from '../../streaming/streaming.api';
import { formatDuration, recordingRangePosition, type EvidenceRange } from '../evidenceRange';
import { recordingClock } from '../recordingPresentation';

export type SegmentsState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; files: RecordingFile[] };

const TICKS = Array.from({ length: 9 }, (_, index) => index);

export function RecordingSegmentsPanel({ state, range, activeKey, selectedRange, onSelect }: {
  state: SegmentsState;
  range: EvidenceRange;
  activeKey: string | null;
  selectedRange: RecordingFile | null;
  onSelect: (file: RecordingFile) => void;
}) {
  const { t, language } = useLanguage();
  const files = state.kind === 'ready' ? state.files : [];
  const includeDate = bangkokDateOf(new Date(range.from)) !== bangkokDateOf(new Date(Date.parse(range.to) - 1));
  const fromMs = Date.parse(range.from), toMs = Date.parse(range.to);
  const durationMs = toMs - fromMs;
  const scrollable = durationMs > 86_400_000;
  const preciseTicks = durationMs < 2 * 3_600_000;
  const stepMs = 3 * 3_600_000;
  const ticks = includeDate
    ? Array.from({ length: Math.ceil(durationMs / stepMs) + 1 }, (_, index) => Math.min(fromMs + index * stepMs, toMs))
      .filter((at, index, all) => index === 0 || index === all.length - 1 || toMs - at >= stepMs / 2)
    : TICKS.map((index) => fromMs + durationMs * index / 8);
  const clock = (file: RecordingFile) => recordingClock(file, language, { includeDate });
  const selected = selectedRange;
  const position = selected ? recordingRangePosition(selected, range) : null;
  const tickLabel = (index: number) => {
    const at = new Date(ticks[index]!);
    if (!includeDate && index === 8 && bangkokDateOf(at) !== bangkokDateOf(new Date(range.from))) return '24:00';
    return includeDate
      ? <><span className="block">{formatDayMonth(at, language)}</span><span className="block">{formatTime(at, language, { seconds: preciseTicks })}</span></>
      : formatTime(at, language, { seconds: preciseTicks });
  };

  return (
    <section aria-label={t('evidence.timeline.title')} className="evidence-recordings flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-title font-semibold">{t('evidence.timeline.title')}</h2>
          <p className={cn('mt-1 text-caption text-muted-foreground', !scrollable && 'evidence-timeline-description')}>{t(scrollable ? 'evidence.timeline.scrollHint' : 'evidence.timeline.description')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-caption text-muted-foreground">
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className="size-3 rounded-sm bg-primary" />
            {t('evidence.timeline.available')}
          </span>
        </div>
      </header>
      <div className="mx-4 min-w-0">
        <div className="evidence-timeline-selection relative h-6" aria-hidden="true">
          {selected && position ? (
            <span className="absolute bottom-0 left-1/2 w-max max-w-full -translate-x-1/2 truncate rounded-md bg-primary px-2 py-1 text-caption font-medium tabular-nums text-primary-foreground"
              title={`${clock(selected)} · ${formatDuration(selected.durationSeconds)}`}>
              {clock(selected)} · {formatDuration(selected.durationSeconds)}
            </span>
          ) : null}
        </div>
        <div className="evidence-timeline-scroll overflow-x-auto pb-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" tabIndex={scrollable ? 0 : undefined} role={scrollable ? 'region' : undefined} aria-label={scrollable ? t('evidence.timeline.scrollHint') : undefined}>
          <div style={scrollable ? { minWidth: `${Math.ceil(durationMs / 86_400_000) * 720}px` } : undefined}>
            <div className={cn('relative', includeDate ? 'h-12' : 'h-8')} aria-hidden="true">
              {ticks.map((at, index) => (
                <div key={index} className="absolute inset-y-0" style={{ left: `${durationMs > 0 ? (at - fromMs) / durationMs * 100 : 0}%` }}>
                  <span className={cn('absolute top-1 whitespace-nowrap text-caption tabular-nums text-muted-foreground',
                    index === 0 ? 'left-0' : index === ticks.length - 1 ? 'right-0' : '-translate-x-1/2',
                    !includeDate && index % 4 !== 0 && 'hidden md:block')}>
                    {tickLabel(index)}
                  </span>
                  <span className="absolute bottom-0 h-3 border-l border-border" />
                </div>
              ))}
            </div>
            <div role="group" aria-label={t('evidence.timeline.label')} className="relative h-8">
              <div aria-hidden="true" className="absolute inset-x-0 top-2 h-3 rounded-sm bg-muted" />
              {files.map((file) => {
                const key = `${file.startAt}|${file.endAt}`;
                const bar = recordingRangePosition(file, range);
                if (!bar) return null;
                const selectedFullSegment = activeKey === key && selectedRange !== null && selectedRange.startAt === file.startAt && selectedRange.endAt === file.endAt;
                return (
                  <button key={key} type="button" aria-label={t('evidence.timeline.open', { range: clock(file) })}
                    aria-pressed={selectedFullSegment} title={`${clock(file)} · ${formatDuration(file.durationSeconds)}`}
                    onClick={() => onSelect(file)} style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
                    className="group absolute inset-y-0 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                    <span aria-hidden="true" className={cn('absolute inset-x-0 top-2 h-3 rounded-sm bg-primary/45 transition-colors group-hover:bg-primary motion-reduce:transition-none', selectedFullSegment && 'bg-primary')} />
                  </button>
                );
              })}
              {position ? <span aria-hidden="true" className="pointer-events-none absolute top-2 h-3 rounded-sm bg-primary" style={{ left: `${position.left}%`, width: `${position.width}%` }} /> : null}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
