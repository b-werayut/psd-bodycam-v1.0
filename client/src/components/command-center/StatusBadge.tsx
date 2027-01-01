import type { LucideIcon } from 'lucide-react';
import type { ComponentPropsWithoutRef } from 'react';

import { cn } from '@/lib/utils';

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'destructive';
export type StatusTint = 'always' | 'attention' | 'never';

interface StatusBadgeProps extends ComponentPropsWithoutRef<'span'> {
  tone: StatusTone;
  icon?: LucideIcon | undefined;
  tint?: StatusTint | undefined;
}

const INK: Record<StatusTone, string> = {
  neutral: 'text-muted-foreground',
  info: 'text-info-ink',
  success: 'text-success-ink',
  warning: 'text-warning-foreground',
  destructive: 'text-destructive-ink',
};

const SURFACE: Record<StatusTone, string> = {
  neutral: 'bg-muted',
  info: 'bg-info-soft',
  success: 'bg-success-soft',
  warning: 'bg-warning-soft',
  destructive: 'bg-destructive-soft',
};

const DOT: Record<StatusTone, string> = {
  neutral: 'bg-unknown',
  info: 'bg-info',
  success: 'bg-success',
  warning: 'bg-warning',
  destructive: 'bg-destructive',
};

function isTinted(tone: StatusTone, tint: StatusTint): boolean {
  if (tint === 'attention') return tone === 'warning' || tone === 'destructive';
  return tint === 'always';
}

export function StatusDot({ tone }: { tone: StatusTone }) {
  return <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', DOT[tone])} />;
}

export function StatusBadge({ tone, icon: Icon, tint = 'always', children, className, ...props }: StatusBadgeProps) {
  return (
    <span
      data-tone={tone}
      className={cn(
        'inline-flex w-fit max-w-full items-center gap-1.5 whitespace-nowrap text-caption font-medium',
        INK[tone],
        isTinted(tone, tint) && ['rounded-md px-2 py-0.5', SURFACE[tone]],
        className,
      )}
      {...props}
    >
      {Icon ? <Icon aria-hidden="true" className="size-3.5 shrink-0" /> : <StatusDot tone={tone} />}
      {children}
    </span>
  );
}
