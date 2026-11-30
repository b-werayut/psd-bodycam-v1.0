import { useLanguage } from '@/i18n/useLanguage';
import { formatDateTime, formatTime } from '@/lib/time';
import type { RecordingFile } from '../../streaming/streaming.api';
import { recordingDateLabel } from '../recordingPresentation';

export function RecordingInterval({ range }: { range: Pick<RecordingFile, 'startAt' | 'endAt'> }) {
  const { language } = useLanguage();
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <span className="text-caption font-normal text-muted-foreground">{recordingDateLabel(range, language)}</span>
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
