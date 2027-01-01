import { useId, type ReactNode, type Ref } from 'react';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface DataPanelProps {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
  titleRef?: Ref<HTMLHeadingElement>;
}

export function DataPanel({
  title,
  description,
  actions,
  children,
  className,
  contentClassName,
  titleRef,
}: DataPanelProps) {
  const titleId = useId();

  return (
    <Card
      role="region"
      aria-labelledby={titleId}
      className={cn('overflow-hidden rounded-xl', className)}
    >
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pb-3 pt-3.5">
        <div className="min-w-0">
          <CardTitle
            ref={titleRef}
            id={titleId}
            tabIndex={titleRef ? -1 : undefined}
            className={cn('text-ink outline-none', titleRef && 'scroll-mt-24')}
          >
            {title}
          </CardTitle>
          {description ? (
            <CardDescription className="mt-0.5">{description}</CardDescription>
          ) : null}
        </div>
        {actions ? (
          <div className="flex max-w-full flex-wrap items-center justify-end gap-2">
            {actions}
          </div>
        ) : null}
      </CardHeader>
      <CardContent className={contentClassName}>{children}</CardContent>
    </Card>
  );
}
