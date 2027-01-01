import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

export type MetricTone = 'neutral' | 'info' | 'success' | 'warning' | 'destructive';

interface MetricSummaryProps {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  icon?: ReactNode;
  tone?: MetricTone;
  className?: string;
}

const ICON_TONE: Record<MetricTone, string> = {
  neutral: 'text-chart-1',
  info: 'text-info',
  success: 'text-success',
  warning: 'text-warning-foreground',
  destructive: 'text-destructive',
};

export function MetricSummary({ label, value, detail, icon, tone = 'neutral', className }: MetricSummaryProps) {
  return (
    <div
      role="group"
      aria-label={label}
      data-tone={tone}
      className={cn('flex min-w-0 flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3', className)}
    >
      <p className="flex min-w-0 items-center gap-2 text-caption font-medium text-muted-foreground">
        {icon ? (
          <span data-slot="metric-icon" className={cn('flex shrink-0 [&_svg]:size-4', ICON_TONE[tone])}>
            {icon}
          </span>
        ) : null}
        <span className="min-w-0">{label}</span>
      </p>
      <div className="text-heading font-semibold tabular-nums tracking-[-0.01em] text-ink">{value}</div>
      {detail ? <div className="text-caption text-muted-foreground">{detail}</div> : null}
    </div>
  );
}

export function MetricStrip({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <section
      aria-label={label}
      className={cn(
        'grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border [&>*]:rounded-none [&>*]:border-0',
        className,
      )}
    >
      {children}
    </section>
  );
}
