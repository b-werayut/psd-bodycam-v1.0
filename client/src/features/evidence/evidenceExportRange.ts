import type { TranslationKey } from '@/i18n/locales/th';
import type { RecordingFile } from '../streaming/streaming.api';
import { bangkokLocalInput, type EvidenceRange } from './evidenceRange';

export function exportLocalInput(iso: string): string {
  const milliseconds = new Date(iso).getUTCMilliseconds();
  return bangkokLocalInput(iso) + (milliseconds ? `.${String(milliseconds).padStart(3, '0')}` : '');
}

function parseLocalInput(value: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(value);
  if (!match) return null;
  const local = `${match[1]}:${match[2] ?? '00'}`;
  const at = new Date(`${local}${match[3] ? `.${match[3]}` : ''}+07:00`);
  if (!Number.isFinite(at.getTime()) || bangkokLocalInput(at) !== local) return null;
  return at.toISOString();
}

export function validateExportRange(
  inputs: EvidenceRange,
  segment: Pick<RecordingFile, 'startAt' | 'endAt'>,
  maxMinutes: number | null,
): { kind: 'valid'; range: EvidenceRange; durationSeconds: number } | { kind: 'invalid'; error: TranslationKey } {
  if (!inputs.from || !inputs.to) return { kind: 'invalid', error: 'evidence.errorRangeRequired' };
  const from = parseLocalInput(inputs.from), to = parseLocalInput(inputs.to);
  if (!from || !to) return { kind: 'invalid', error: 'evidence.errorRangeInvalid' };
  const start = Date.parse(from), end = Date.parse(to);
  if (end <= start) return { kind: 'invalid', error: 'evidence.errorRangeOrder' };
  if (start < Date.parse(segment.startAt) || end > Date.parse(segment.endAt)) {
    return { kind: 'invalid', error: 'evidence.download.outsideSegment' };
  }
  if (maxMinutes !== null && end - start > maxMinutes * 60_000) {
    return { kind: 'invalid', error: 'evidence.download.rangeTooLong' };
  }
  return { kind: 'valid', range: { from, to }, durationSeconds: (end - start) / 1000 };
}
