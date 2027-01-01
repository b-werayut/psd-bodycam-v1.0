import { CircleCheck, CircleX, TriangleAlert, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useLanguage } from '@/i18n/useLanguage';

const TONE = {
  success: {
    icon: CircleCheck,
    iconClassName: 'text-success',
    duration: 4000,
  },
  error: {
    icon: CircleX,
    iconClassName: 'text-destructive',
    duration: 8000,
  },
  warning: {
    icon: TriangleAlert,
    iconClassName: 'text-warning-foreground',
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
    <div data-tone={tone} className="pointer-events-auto relative flex w-full items-start gap-3 rounded-xl border border-border bg-popover py-2.5 pl-4 pr-2.5 text-popover-foreground shadow-lg">
      <Icon aria-hidden="true" className={cn('mt-2 size-5 shrink-0', meta.iconClassName)} />
      <div className="min-w-0 flex-1 py-2 text-control [overflow-wrap:anywhere]">
        <p className="font-semibold">{title}</p>
        {description ? <p className="mt-0.5 text-muted-foreground">{description}</p> : null}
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
        className="shrink-0 text-muted-foreground hover:text-foreground"
        aria-label={`${t('common.close')}: ${title}`}
        onClick={onDismiss}
      >
        <X aria-hidden="true" className="size-4" />
      </Button>
    </div>
  );
}

function show(tone: ActionToastTone, title: string, description?: string, action?: ActionToastAction) {
  return toast.custom(
    (id) => <ActionToastCard tone={tone} title={title} description={description} action={action} onDismiss={() => toast.dismiss(id)} />,
    {
      duration: TONE[tone].duration,
      className: 'w-full !duration-slow',
      style: !description && !action
        ? { width: 'max-content', maxWidth: 'min(24rem, calc(100vw - 24px))', marginInline: 'auto' }
        : {},
    },
  );
}

export const actionToast = {
  success: (title: string, description?: string) => show('success', title, description),
  error: (title: string, description?: string) => show('error', title, description),
  warning: (title: string, description?: string) => show('warning', title, description),
  alert: (title: string, description: string | undefined, action: ActionToastAction) =>
    show('warning', title, description, action),
};
