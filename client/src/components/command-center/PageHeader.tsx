import { useId, type ReactNode } from 'react';

import { cn } from '@/lib/utils';
import { useDocumentTitle } from '@/lib/useDocumentTitle';

interface PageHeaderProps {
  title: string;
  eyebrow?: ReactNode;
  description?: string;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  eyebrow,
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
        'flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4',
        className,
      )}
    >
      <div className="min-w-0">
        {eyebrow ? (
          <div className="mb-1 text-caption font-medium text-muted-foreground">
            {eyebrow}
          </div>
        ) : null}
        <h1
          id={titleId}
          className="text-balance text-heading font-semibold text-ink [overflow-wrap:anywhere]"
        >
          {title}
        </h1>
        {description ? (
          <p className="mt-1 max-w-[70ch] text-pretty text-control leading-5 text-muted-foreground">
            {description}
          </p>
        ) : null}
        {meta ? (
          <div className="mt-2 text-xs font-medium text-muted-foreground">{meta}</div>
        ) : null}
      </div>

      {actions ? (
        <div className="flex w-full max-w-full flex-wrap items-center gap-2 [&>*]:min-w-0 [&>*]:flex-1 [&>button]:whitespace-normal sm:w-auto sm:[&>*]:flex-none">
          {actions}
        </div>
      ) : null}
    </header>
  );
}
