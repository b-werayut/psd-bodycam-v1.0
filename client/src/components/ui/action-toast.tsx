import { CircleCheck, CircleX, TriangleAlert, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useLanguage } from '@/i18n/useLanguage';

import './action-toast.css';

const TONE = {
  success: {
    icon: CircleCheck,
    iconClassName: 'bg-success/10 text-success',
    accentClassName: 'bg-success',
    duration: 4000,
  },
  error: {
    icon: CircleX,
    iconClassName: 'bg-destructive/10 text-destructive',
    accentClassName: 'bg-destructive',
    duration: 8000,
  },
  alert: {
    icon: TriangleAlert,
    iconClassName: 'bg-warning/15 text-warning-foreground',
    accentClassName: 'bg-warning',
    duration: 10000,
  },
} as const;

export type ActionToastAction = { label: string; onClick: () => void };

export type ActionToastTone = keyof typeof TONE;

function ActionToastCard({
  tone,
  title,
  description,
  action,
  onDismiss,
}: {
  tone: ActionToastTone;
  title: string;
  description: string | undefined;
  action: ActionToastAction | undefined;
  onDismiss: () => void;
}) {
  const { t } = useLanguage();
  const meta = TONE[tone];
  const Icon = meta.icon;

  return (
    <div className="pointer-events-auto relative flex min-h-[76px] w-full items-start gap-3 overflow-hidden rounded-xl border border-border/80 bg-surface p-4 text-foreground shadow-md">
      <div
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-full',
          meta.iconClassName,
        )}
      >
        <Icon aria-hidden="true" className="size-5" />
      </div>
      <div className="min-w-0 flex-1 self-center [overflow-wrap:anywhere]">
        <p className="text-sm font-semibold leading-6">{title}</p>
        {description ? (
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{description}</p>
        ) : null}
        {action ? (
          <Button type="button" variant="outline" size="sm" className="mt-3 max-w-full whitespace-normal" onClick={action.onClick}>
            {action.label}
          </Button>
        ) : null}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="-mr-1 shrink-0 text-muted-foreground hover:text-foreground"
        aria-label={`${t('common.close')}: ${title}`}
        onClick={onDismiss}
      >
        <X aria-hidden="true" className="size-4" />
      </Button>
      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-border/40">
        <div
          className={cn('action-toast-progress h-full w-full origin-left rounded-full', meta.accentClassName)}
          style={{ animationDuration: `${meta.duration}ms` }}
        />
      </div>
    </div>
  );
}

function show(tone: ActionToastTone, title: string, description?: string, action?: ActionToastAction) {
  return toast.custom(
    (id) => <ActionToastCard tone={tone} title={title} description={description} action={action} onDismiss={() => toast.dismiss(id)} />,
    {
      duration: TONE[tone].duration,
      className: 'w-full',
      style: !description && !action
        ? { width: 'max-content', maxWidth: 'min(24rem, calc(100vw - 24px))', marginInline: 'auto' }
        : {},
    },
  );
}

export const actionToast = {
  success: (title: string, description?: string) => show('success', title, description),
  error: (title: string, description?: string) => show('error', title, description),
  warning: (title: string, description?: string) => show('alert', title, description),
  alert: (title: string, description: string | undefined, action: ActionToastAction) =>
    show('alert', title, description, action),
};
