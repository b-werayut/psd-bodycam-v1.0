import { Download } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useLanguage } from '@/i18n/useLanguage';
import type { RecordingFile } from '../../streaming/streaming.api';
import { exportLocalInput, validateExportRange } from '../evidenceExportRange';
import { formatDuration, type EvidenceRange } from '../evidenceRange';
import { RecordingInterval } from './RecordingInterval';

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
  const result = validateExportRange(inputs, segment, maxMinutes);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent closeLabel={t('common.close')} onCloseAutoFocus={(event) => { event.preventDefault(); onRestoreFocus(); }}>
        <DialogHeader>
          <DialogTitle>{t('evidence.download.rangeTitle')}</DialogTitle>
          <DialogDescription>{t('evidence.download.rangeHint')}</DialogDescription>
        </DialogHeader>
        <form noValidate className="flex min-w-0 flex-col gap-4" onSubmit={(event) => {
          event.preventDefault();
          if (policy.kind === 'ready' && result.kind === 'valid') onConfirm(result.range);
        }}>
          <div className="rounded-lg border border-border bg-muted/40 p-3 text-caption">
            <p className="font-medium">{t('evidence.download.segmentBounds')}</p>
            <div className="mt-2"><RecordingInterval range={segment} /></div>
          </div>
          <FieldGroup className="gap-3">
            {(['from', 'to'] as const).map((field) => (
              <Field key={field} className="min-w-0">
                <FieldLabel htmlFor={`evidence-export-${field}`}>{t(field === 'from' ? 'evidence.range.from' : 'evidence.range.to')}</FieldLabel>
                <Input id={`evidence-export-${field}`} type="datetime-local" step="any"
                  min={exportLocalInput(segment.startAt)} max={exportLocalInput(segment.endAt)} value={inputs[field]}
                  onChange={(event) => setInputs((current) => ({ ...current, [field]: event.target.value }))}
                  aria-invalid={result.kind === 'invalid'} aria-describedby="evidence-export-hint evidence-export-error"
                  className="min-w-0 max-w-full tabular-nums" />
              </Field>
            ))}
          </FieldGroup>
          <div id="evidence-export-hint" className="flex flex-col gap-1 text-caption text-muted-foreground">
            <p>{t('evidence.download.bangkokTime')}</p>
            {maxMinutes !== null ? <p>{t('evidence.download.cap', { n: maxMinutes })}</p> : null}
            {result.kind === 'valid' ? <p>{t('evidence.segments.duration', { duration: formatDuration(result.durationSeconds) })}</p> : null}
          </div>
          {policy.kind === 'loading' ? <p role="status" className="text-caption text-muted-foreground">{t('evidence.download.policyLoading')}</p> : null}
          {policy.kind === 'error' ? (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-caption text-destructive">
              <p>{t('evidence.download.policyFailed')}</p>
              <Button type="button" variant="outline" size="sm" onClick={onRetryPolicy}>{t('common.retry')}</Button>
            </div>
          ) : null}
          <p id="evidence-export-error" role={result.kind === 'invalid' ? 'alert' : undefined} className="text-caption text-destructive">
            {result.kind === 'invalid' ? t(result.error, { n: maxMinutes ?? 0 }) : null}
          </p>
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
