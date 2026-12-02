import { useLanguage } from '@/i18n/useLanguage';
import { formatDateTime, formatTime } from '@/lib/time';
import type { RecordingFile } from '../../streaming/streaming.api';
import { formatDuration } from '../evidenceRange';
import { recordingDateLabel } from '../recordingPresentation';

export function RecordingInterval({ range, durationSeconds }: { range: Pick<RecordingFile, 'startAt' | 'endAt'>; durationSeconds?: number }) {
  const { t, language } = useLanguage();
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <span className="flex flex-wrap gap-x-2 gap-y-0.5 text-caption font-normal text-muted-foreground">
        <span>{recordingDateLabel(range, language)}</span>
        {durationSeconds !== undefined ? <span className="tabular-nums">{t('evidence.segments.duration', { duration: formatDuration(durationSeconds) })}</span> : null}
      </span>
      <span className="text-control font-semibold tabular-nums">
        <time dateTime={range.startAt} title={formatDateTime(range.startAt, language, { seconds: true })}>
          {formatTime(range.startAt, language, { seconds: true })}
        </time>
        {' – '}
        <time dateTime={range.endAt} title={formatDateTime(range.endAt, language, { seconds: true })}>
          {formatTime(range.endAt, language, { seconds: true })}
        </time>
      </span>
    </span>
  );
}
