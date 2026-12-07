import { CircleCheck, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const TONE = {
  success: {
    icon: CircleCheck,
    iconClassName: 'bg-success/10 text-success',
    accentClassName: 'bg-success',
    titleClassName: 'text-success',
    duration: 4000,
  },
  error: {
    icon: TriangleAlert,
    iconClassName: 'bg-destructive/10 text-destructive',
    accentClassName: 'bg-destructive',
    titleClassName: 'text-destructive',
    duration: 8000,
  },
  alert: {
    icon: TriangleAlert,
    iconClassName: 'bg-warning/15 text-warning-foreground',
    accentClassName: 'bg-warning',
    titleClassName: 'text-warning-foreground',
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
}: {
  tone: ActionToastTone;
  title: string;
  description: string | undefined;
  action: ActionToastAction | undefined;
}) {
  const meta = TONE[tone];
  const Icon = meta.icon;

  return (
    <div className="pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-xl bg-surface p-4 text-foreground shadow-lg ring-1 ring-border/80">
      <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-1', meta.accentClassName)} />
      <div
        className={cn(
          'ml-1 flex size-10 shrink-0 items-center justify-center rounded-lg',
          meta.iconClassName,
        )}
      >
        <Icon aria-hidden="true" className="size-5" />
      </div>
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm font-semibold', meta.titleClassName)}>{title}</p>
        {description ? (
          <p className="mt-0.5 line-clamp-3 text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action ? (
        <Button type="button" variant="outline" size="sm" className="shrink-0 self-center" onClick={action.onClick}>
          {action.label}
        </Button>
      ) : null}
    </div>
  );
}

function show(tone: ActionToastTone, title: string, description?: string, action?: ActionToastAction) {
  return toast.custom(
    () => <ActionToastCard tone={tone} title={title} description={description} action={action} />,
    { duration: TONE[tone].duration },
  );
}

export const actionToast = {
  success: (title: string, description?: string) => show('success', title, description),
  error: (title: string, description?: string) => show('error', title, description),
  alert: (title: string, description: string | undefined, action: ActionToastAction) =>
    show('alert', title, description, action),
};
