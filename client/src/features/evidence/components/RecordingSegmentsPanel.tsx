import { useCallback, useEffect, useRef, useState } from 'react';
import { Close as PopoverClose } from '@radix-ui/react-popover';
import { Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';
import { bangkokDateOf } from '@/features/tracking-history/historyRange';
import { formatDayMonth, formatTime } from '@/lib/time';
import type { RecordingFile } from '../../streaming/streaming.api';
import { formatDuration, recordingRangePosition, timelineTargets, type EvidenceRange } from '../evidenceRange';
import { recordingClock } from '../recordingPresentation';
import { RecordingInterval } from './RecordingInterval';

export type SegmentsState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; files: RecordingFile[] };

const TICKS = Array.from({ length: 9 }, (_, index) => index);
const fileKey = (file: RecordingFile) => `${file.startAt}|${file.endAt}`;

export function RecordingSegmentsPanel({ state, range, idleHint, activeKey, selectedRange, onSelect }: {
  state: SegmentsState;
  range: EvidenceRange;
  idleHint?: string;
  activeKey: string | null;
  selectedRange: RecordingFile | null;
  onSelect: (file: RecordingFile) => void;
}) {
  const { t, language } = useLanguage();
  const title = t(state.kind === 'idle' ? 'evidence.timeline.idle' : 'evidence.timeline.title');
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
  const timeline = useRef<HTMLDivElement>(null);
  const observerRef = useRef<ResizeObserver | null>(null);
  const [minPercent, setMinPercent] = useState(0);
  const measureTrack = useCallback((track: HTMLDivElement | null) => {
    observerRef.current?.disconnect();
    if (!track) return;
    const observer = new ResizeObserver((entries) => {
      for (const { contentRect: { width, height } } of entries) {
        setMinPercent(height >= 44 && width > 0 ? Math.min(100, height / width * 100) : 0);
      }
    });
    observer.observe(track);
    observerRef.current = observer;
  }, []);

  const isSelected = (file: RecordingFile) => activeKey === fileKey(file) &&
    selectedRange !== null && selectedRange.startAt === file.startAt && selectedRange.endAt === file.endAt;
  const selectionStart = position?.left;
  useEffect(() => {
    const el = timeline.current;
    if (!el || !scrollable || selectionStart == null) return;
    const offset = el.scrollWidth * selectionStart / 100;
    if (offset < el.scrollLeft || offset > el.scrollLeft + el.clientWidth - 16) {
      el.scrollLeft = Math.max(0, offset - el.clientWidth / 3);
    }
  }, [selectionStart, scrollable]);

  function scrollTimeline(direction: number) {
    timeline.current?.scrollBy({
      left: direction * timeline.current.clientWidth * 0.8,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  const tickLabel = (timestamp: number, index: number) => {
    const at = new Date(timestamp);
    if (!includeDate && index === 8 && bangkokDateOf(at) !== bangkokDateOf(new Date(range.from))) return '24:00';
    return includeDate
      ? <><span className="block">{formatDayMonth(at, language)}</span><span className="block">{formatTime(at, language, { seconds: preciseTicks })}</span></>
      : formatTime(at, language, { seconds: preciseTicks });
  };

  return (
    <section aria-label={title} className="evidence-recordings flex min-w-0 shrink-0 flex-col gap-1 border-t border-border bg-card px-3 py-2 lg:px-4">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {selected && position ? (
          <span className="order-last rounded-md bg-accent px-2 py-1 text-caption font-medium tabular-nums text-accent-foreground xl:order-none">
            {t('evidence.selected')} · {clock(selected)} · {formatDuration(selected.durationSeconds)}
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-2 text-caption text-muted-foreground">
          {state.kind === 'idle' ? idleHint : (
            <>
              <span aria-hidden="true" className="size-3 rounded-sm bg-primary/65 dark:bg-link/60" />
              {t('evidence.timeline.available')}
            </>
          )}
          {scrollable ? (
            <>
              <Button type="button" size="icon" variant="outline" aria-label={t('evidence.before')} onClick={() => scrollTimeline(-1)}>
                <ChevronLeft aria-hidden="true" />
              </Button>
              <Button type="button" size="icon" variant="outline" aria-label={t('evidence.after')} onClick={() => scrollTimeline(1)}>
                <ChevronRight aria-hidden="true" />
              </Button>
            </>
          ) : null}
        </div>
      </header>
      <div className="min-w-0">
        <div ref={timeline} className="evidence-timeline-scroll overflow-x-auto pb-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" tabIndex={scrollable ? 0 : undefined} role={scrollable ? 'region' : undefined} aria-label={scrollable ? t('evidence.timeline.scrollHint') : undefined}>
          <div style={scrollable ? { minWidth: `${Math.ceil(durationMs / 86_400_000) * 720}px` } : undefined}>
            <div className={cn('relative', includeDate ? 'h-12' : 'h-8')} aria-hidden="true">
              {ticks.map((at, index) => (
                <div key={index} className="absolute inset-y-0" style={{ left: `${durationMs > 0 ? (at - fromMs) / durationMs * 100 : 0}%` }}>
                  <span className={cn('absolute top-1 whitespace-nowrap text-caption tabular-nums text-muted-foreground',
                    index === 0 ? 'left-0' : index === ticks.length - 1 ? 'right-0' : '-translate-x-1/2',
                    !includeDate && index % 4 !== 0 && 'hidden md:block',
                    !includeDate && preciseTicks && index % 2 !== 0 && 'lg:max-xl:hidden')}>
                    {tickLabel(at, index)}
                  </span>
                  <span className="absolute bottom-0 h-3 border-l border-border" />
                </div>
              ))}
            </div>
            <div ref={measureTrack} role="group" aria-label={t('evidence.timeline.label')} className="evidence-track relative h-8">
              <div aria-hidden="true" className="absolute inset-x-0 top-2 h-3 rounded-sm bg-muted" />
              {timelineTargets(files, range, minPercent).map(({ left, right, clips }) => {
                const first = clips[0].file;
                const key = fileKey(first);
                const width = right - left;
                const target = {
                  style: { left: `${left}%`, width: `${width}%` },
                  className: 'group absolute inset-y-0 cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                };
                const bars = clips.map((bar) => (
                  <span key={fileKey(bar.file)} aria-hidden="true"
                    style={{ left: `min(${(bar.left - left) / width * 100}%, 100% - 2px)`, width: `${bar.width / width * 100}%` }}
                    className="absolute top-2 h-3 min-w-[2px] rounded-sm bg-primary/65 transition-colors group-hover:bg-primary motion-reduce:transition-none dark:bg-link/60 dark:group-hover:bg-link" />
                ));
                if (clips.length === 1) return (
                  <button key={key} type="button" {...target} aria-label={t('evidence.timeline.open', { range: clock(first) })}
                    aria-pressed={isSelected(first)} title={`${clock(first)} · ${formatDuration(first.durationSeconds)}`}
                    onClick={() => onSelect(first)}>
                    {bars}
                  </button>
                );
                const label = t('evidence.timeline.choose', { count: clips.length, range: clock(first) });
                return (
                  <Popover key={key}>
                    <PopoverTrigger asChild>
                      <button type="button" {...target} aria-label={label}>
                        {bars}
                        <span className="absolute bottom-0 left-1/2 inline-flex -translate-x-1/2 items-center rounded-md bg-accent px-1 text-caption font-semibold text-accent-foreground">
                          {clips.length}<ChevronDown className="size-3.5" aria-hidden="true" />
                        </span>
                      </button>
                    </PopoverTrigger>
                    <PopoverContent side="top" aria-label={label} className="w-72 p-1">
                      <div className="max-h-[45dvh] overflow-y-auto overscroll-contain">
                        {clips.map(({ file }) => (
                          <PopoverClose key={fileKey(file)} asChild>
                            <Button type="button" variant="ghost" aria-pressed={isSelected(file)} onClick={() => onSelect(file)}
                              className="min-h-11 w-full justify-between whitespace-normal px-3 text-left focus-visible:ring-inset focus-visible:ring-offset-0 aria-pressed:bg-accent aria-pressed:ring-inset">
                              <RecordingInterval range={file} durationSeconds={file.durationSeconds} />
                              {isSelected(file) ? <Check className="size-4 text-link" aria-hidden="true" /> : null}
                            </Button>
                          </PopoverClose>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                );
              })}
              {position ? <span aria-hidden="true" className="pointer-events-none absolute top-2 h-3 min-w-[2px] rounded-sm bg-primary dark:bg-link" style={{ left: `min(${position.left}%, 100% - 2px)`, width: `${position.width}%` }} /> : null}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
