import { Download } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useLanguage } from '@/i18n/useLanguage';
import { formatTime } from '@/lib/time';
import type { RecordingFile } from '../../streaming/streaming.api';
import { exportLocalInput, validateExportRange } from '../evidenceExportRange';
import { formatDuration, type EvidenceRange } from '../evidenceRange';
import { recordingDateLabel } from '../recordingPresentation';

export type ExportPolicyState = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; maxMinutes: number };

export function EvidenceExportDialog({ segment, initialRange, policy, onClose, onConfirm, onRetryPolicy, onRestoreFocus }: {
  segment: RecordingFile;
  initialRange: EvidenceRange | null;
  policy: ExportPolicyState;
  onClose: () => void;
  onConfirm: (range: EvidenceRange) => void;
  onRetryPolicy: () => void;
  onRestoreFocus: () => void;
}) {
  const { t, language } = useLanguage();
  const [inputs, setInputs] = useState(() => ({
    from: exportLocalInput(initialRange?.from ?? segment.startAt),
    to: exportLocalInput(initialRange?.to ?? segment.endAt),
  }));
  const maxMinutes = policy.kind === 'ready' ? policy.maxMinutes : null;
  const selectedInterval = validateExportRange(inputs, segment, null);
  const result = maxMinutes === null ? selectedInterval : validateExportRange(inputs, segment, maxMinutes);
  const segmentMin = exportLocalInput(segment.startAt);
  const segmentMax = exportLocalInput(segment.endAt);
  const startMax = inputs.to && inputs.to < segmentMax ? inputs.to : segmentMax;
  const endMin = inputs.from > segmentMin ? inputs.from : segmentMin;

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent closeLabel={t('common.close')} onCloseAutoFocus={(event) => { event.preventDefault(); onRestoreFocus(); }}>
        <DialogHeader>
          <DialogTitle>{t('evidence.download.rangeTitle')}</DialogTitle>
          <DialogDescription>{t('evidence.download.rangeHint')}</DialogDescription>
        </DialogHeader>
        <form noValidate className="flex min-w-0 flex-col gap-4" onSubmit={(event) => {
          event.preventDefault();
          if (policy.kind === 'ready' && result.kind === 'valid') onConfirm(result.range);
        }}>
          <section aria-labelledby="evidence-export-summary-title" aria-live="polite" className="rounded-lg border border-border bg-muted/40 p-4">
            <h3 id="evidence-export-summary-title" className="text-control font-semibold">{t('evidence.download.selectedRange')}</h3>
            {selectedInterval.kind === 'valid' ? (
              <div className="mt-3">
                <p className="text-caption text-muted-foreground">
                  {recordingDateLabel({ startAt: selectedInterval.range.from, endAt: selectedInterval.range.to }, language)}
                </p>
                <p className="mt-1 text-lg font-semibold tabular-nums sm:text-xl">
                  <time dateTime={selectedInterval.range.from} className="whitespace-nowrap">{formatTime(selectedInterval.range.from, language, { seconds: true })}</time>
                  {' – '}
                  <time dateTime={selectedInterval.range.to} className="whitespace-nowrap">{formatTime(selectedInterval.range.to, language, { seconds: true })}</time>
                </p>
                <dl className="mt-3 flex items-center justify-between gap-3 border-t border-border/70 pt-3">
                  <dt className="text-caption text-muted-foreground">{t('evidence.download.selectedDuration')}</dt>
                  {' '}
                  <dd className="text-lg font-semibold tabular-nums">{formatDuration(selectedInterval.durationSeconds)}</dd>
                </dl>
              </div>
            ) : <p className="mt-2 text-caption text-muted-foreground">{t('evidence.download.checkRange')}</p>}
          </section>
          <FieldGroup className="gap-3">
            {(['from', 'to'] as const).map((field) => (
              <Field key={field} className="min-w-0">
                <FieldLabel htmlFor={`evidence-export-${field}`}>{t(field === 'from' ? 'evidence.range.from' : 'evidence.range.to')}</FieldLabel>
                <Input id={`evidence-export-${field}`} type="datetime-local" step="any"
                  min={field === 'from' ? segmentMin : endMin} max={field === 'from' ? startMax : segmentMax} value={inputs[field]}
                  onChange={(event) => setInputs((current) => ({ ...current, [field]: event.target.value }))}
                  aria-invalid={result.kind === 'invalid'} aria-describedby={result.kind === 'invalid' ? 'evidence-export-hint evidence-export-error' : 'evidence-export-hint'}
                  className="min-w-0 max-w-full tabular-nums" />
              </Field>
            ))}
          </FieldGroup>
          {result.kind === 'invalid' ? <p id="evidence-export-error" role="alert" className="text-caption text-destructive">
            {t(result.error, { n: maxMinutes ?? 0 })}
          </p> : null}
          <div id="evidence-export-hint" className="flex flex-col gap-1 text-caption text-muted-foreground">
            {maxMinutes !== null ? <p>{t('evidence.download.cap', { n: maxMinutes })}</p> : null}
          </div>
          {policy.kind === 'loading' ? <p role="status" className="text-caption text-muted-foreground">{t('evidence.download.policyLoading')}</p> : null}
          {policy.kind === 'error' ? (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-caption text-destructive">
              <p>{t('evidence.download.policyFailed')}</p>
              <Button type="button" variant="outline" size="sm" onClick={onRetryPolicy}>{t('common.retry')}</Button>
            </div>
          ) : null}
          <DialogFooter className="border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={policy.kind !== 'ready' || result.kind !== 'valid'}>
              <Download aria-hidden="true" />{t('evidence.download.confirm')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
