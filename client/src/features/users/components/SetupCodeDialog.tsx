import { useState } from 'react';
import { Check, Copy, TriangleAlert } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useLanguage } from '@/i18n/useLanguage';
import { formatDateTime } from '@/lib/time';

export function SetupCodeDialog({
  code,
  expiresAt,
  username,
  onClose,
}: {
  code: string;
  expiresAt: string;
  username: string;
  onClose: () => void;
}) {
  const { t, language } = useLanguage();
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copied = copyState === 'copied';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  };

  return (
    <Dialog open>
      <DialogContent
        closeLabel={t('users.form.close')}
        hideClose
        className="sm:max-w-md"
        onEscapeKeyDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t('users.setup.dialogTitle')}</DialogTitle>
          <DialogDescription>{t('users.setup.dialogBody', { name: username })}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-muted/40 px-4 py-5">
          <output aria-live="polite" className="nwl-mono text-3xl font-semibold tracking-[0.2em] tabular-nums">
            {code}
          </output>
          <span className="text-caption text-muted-foreground">
            {t('users.setup.expires', { time: formatDateTime(expiresAt, language) })}
          </span>
          <Button type="button" variant="outline" onClick={() => void copy()} className="mt-1 min-h-11 gap-2">
            {copied ? (
              <Check data-icon="inline-start" aria-hidden="true" />
            ) : (
              <Copy data-icon="inline-start" aria-hidden="true" />
            )}
            {t(copied ? 'users.setup.copied' : 'users.setup.copy')}
          </Button>
          <p aria-live="polite" className="min-h-4 text-caption text-destructive">
            {copyState === 'failed' ? t('users.setup.copyFailed') : null}
          </p>
        </div>

        <Alert feedbackScope="form">
          <div className="flex items-center justify-center gap-2 text-center">
            <TriangleAlert aria-hidden="true" className="shrink-0" />
            <AlertDescription>{t('users.setup.onceWarning')}</AlertDescription>
          </div>
        </Alert>

        <DialogFooter>
          <Button type="button" onClick={onClose} className="min-h-11">
            {t('users.setup.done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
