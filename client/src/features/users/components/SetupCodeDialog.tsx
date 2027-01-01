import { useState } from 'react';
import { Check, Copy, TriangleAlert } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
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

        <DialogBody>
          <div className="flex flex-col items-center gap-2 rounded-lg bg-muted/60 px-4 py-5">
            <output aria-live="polite" className="pl-[0.12em] text-display font-semibold tracking-[0.12em] tabular-nums text-ink">
              {code}
            </output>
            <span className="text-caption text-muted-foreground">
              {t('users.setup.expires', { time: formatDateTime(expiresAt, language) })}
            </span>
            <Button type="button" variant="outline" onClick={() => void copy()} className="mt-1">
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {t(copied ? 'users.setup.copied' : 'users.setup.copy')}
            </Button>
            <p aria-live="polite" className="text-caption text-destructive-ink empty:sr-only">
              {copyState === 'failed' ? t('users.setup.copyFailed') : null}
            </p>
          </div>

          <Alert variant="warning" feedbackScope="form">
            <TriangleAlert aria-hidden="true" />
            <AlertDescription>{t('users.setup.onceWarning')}</AlertDescription>
          </Alert>
        </DialogBody>

        <DialogFooter>
          <Button type="button" onClick={onClose}>
            {t('users.setup.done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
