import type { ReactNode } from 'react';

import { HorizontalScrollRegion } from '@/components/ui/horizontal-scroll-region';
import { cn } from '@/lib/utils';

interface DataTableFrameProps {
  label: string;
  footer?: ReactNode;
  children: ReactNode;
  toolbar?: ReactNode;
  className?: string;
  viewportClassName?: string;
  stickyEnd?: boolean;
  scrollKey?: string;
}

export function DataTableFrame({
  label,
  footer,
  children,
  toolbar,
  className,
  viewportClassName,
  stickyEnd = false,
  scrollKey,
}: DataTableFrameProps) {
  return (
    <section
      role="region"
      aria-label={label}
      className={cn('overflow-hidden rounded-xl border border-border bg-card', className)}
    >
      {toolbar && <div className="border-b border-border p-3 sm:px-4">{toolbar}</div>}
      <HorizontalScrollRegion
        label={label}
        endFade={!stickyEnd}
        scrollKey={scrollKey}
        viewportClassName={cn(
          'scroll-pt-12 [&>div]:overflow-visible',
          stickyEnd && 'data-[overflow=true]:[&_tr>.sticky]:shadow-[-1px_0_0_oklch(var(--border))] max-sm:[&_tr>.sticky]:px-1.5',
          viewportClassName,
        )}
      >
        {children}
      </HorizontalScrollRegion>
      {footer ? (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2 text-caption text-muted-foreground">
          {footer}
        </footer>
      ) : null}
    </section>
  );
}
