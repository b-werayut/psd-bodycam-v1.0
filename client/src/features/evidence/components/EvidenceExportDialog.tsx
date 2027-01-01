import { Download } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { DIALOG_FORM, Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { useLanguage } from '@/i18n/useLanguage';
import type { RecordingFile } from '../../streaming/streaming.api';
import { exportLocalInput, validateExportRange } from '../evidenceExportRange';
import { formatDuration, type EvidenceRange } from '../evidenceRange';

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
  const { t } = useLanguage();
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
      <DialogContent className="sm:max-w-md" closeLabel={t('common.close')} onCloseAutoFocus={(event) => { event.preventDefault(); onRestoreFocus(); }}>
        <DialogHeader>
          <DialogTitle>{t('evidence.download.rangeTitle')}</DialogTitle>
          <DialogDescription>{t('evidence.download.rangeHint')}</DialogDescription>
        </DialogHeader>
        <form noValidate className={DIALOG_FORM} onSubmit={(event) => {
          event.preventDefault();
          if (policy.kind === 'ready' && result.kind === 'valid') onConfirm(result.range);
        }}>
          <DialogBody>
            <FieldGroup className="gap-4">
              {(['from', 'to'] as const).map((field) => (
                <Field key={field} className="min-w-0">
                  <FieldLabel htmlFor={`evidence-export-${field}`}>{t(field === 'from' ? 'evidence.range.from' : 'evidence.range.to')}</FieldLabel>
                  <DateTimePicker id={`evidence-export-${field}`} precision="second"
                    label={t(field === 'from' ? 'evidence.range.from' : 'evidence.range.to')}
                    min={field === 'from' ? segmentMin : endMin} max={field === 'from' ? startMax : segmentMax} value={inputs[field]}
                    onChange={(value) => setInputs((current) => ({ ...current, [field]: value }))}
                    aria-invalid={result.kind === 'invalid'} aria-describedby={result.kind === 'invalid' ? 'evidence-export-hint evidence-export-error' : 'evidence-export-hint'} />
                </Field>
              ))}
            </FieldGroup>
            <div className="space-y-1 rounded-lg bg-muted/60 px-3 py-2.5">
              <dl aria-live="polite" className="flex items-center justify-between gap-3">
                <dt className="text-control text-muted-foreground">{t('evidence.download.selectedDuration')}</dt>
                <dd className="text-body font-semibold tabular-nums text-ink">
                  {selectedInterval.kind === 'valid' ? formatDuration(Math.ceil(selectedInterval.durationSeconds)) : '—'}
                </dd>
              </dl>
              <p id="evidence-export-hint" className="text-caption text-muted-foreground">
                {maxMinutes !== null ? t('evidence.download.cap', { n: maxMinutes }) : t('evidence.download.checkRange')}
              </p>
            </div>
            {result.kind === 'invalid' ? <p id="evidence-export-error" role="alert" className="text-caption text-destructive">
              {t(result.error, { n: maxMinutes ?? 0 })}
            </p> : null}
            {policy.kind === 'loading' ? <p role="status" className="text-caption text-muted-foreground">{t('evidence.download.policyLoading')}</p> : null}
            {policy.kind === 'error' ? (
              <div role="alert" className="flex flex-wrap items-center gap-2 text-caption text-destructive">
                <p>{t('evidence.download.policyFailed')}</p>
                <Button type="button" variant="outline" size="sm" onClick={onRetryPolicy}>{t('common.retry')}</Button>
              </div>
            ) : null}
          </DialogBody>
          <DialogFooter>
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
