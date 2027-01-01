import { useId, type ReactNode } from 'react';

import { cn } from '@/lib/utils';
import { useDocumentTitle } from '@/lib/useDocumentTitle';

interface PageHeaderProps {
  title: string;
  description?: string;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  description,
  meta,
  actions,
  className,
}: PageHeaderProps) {
  const titleId = useId();
  useDocumentTitle(title);

  return (
    <header
      aria-labelledby={titleId}
      className={cn(
        'flex flex-col gap-3 sm:flex-row sm:justify-between sm:gap-4',
        meta ? 'sm:items-start' : 'sm:items-center',
        className,
      )}
    >
      <div className="min-w-0">
        <h1
          id={titleId}
          className="text-balance text-heading font-semibold text-ink [overflow-wrap:anywhere]"
        >
          {title}
        </h1>
        {description ? (
          <p className="mt-0.5 max-w-[88ch] text-pretty text-control text-muted-foreground">
            {description}
          </p>
        ) : null}
        {meta ? (
          <div className="mt-2 text-caption text-muted-foreground">{meta}</div>
        ) : null}
      </div>

      {actions ? (
        <div className="flex w-full max-w-full flex-wrap items-center gap-2 [&>*]:min-w-0 [&>*]:flex-1 [&>button]:whitespace-normal sm:w-auto sm:shrink-0 sm:[&>*]:flex-none">
          {actions}
        </div>
      ) : null}
    </header>
  );
}
