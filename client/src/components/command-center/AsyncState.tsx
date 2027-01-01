import { AlertCircle, Inbox, RotateCw, SearchX } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { cn } from '@/lib/utils';
import { LoadingSkeleton, type LoadingSkeletonVariant } from './LoadingSkeleton';

interface AsyncStateProps {
  state: 'loading' | 'empty' | 'filtered-empty' | 'error';
  loadingLabel: string;
  loadingVariant?: LoadingSkeletonVariant;
  emptyTitle: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  filteredEmptyTitle: string;
  filteredEmptyDescription?: string;
  filteredEmptyAction?: ReactNode;
  errorTitle: string;
  errorDescription?: string;
  retryLabel: string;
  onRetry?: () => void;
  framed?: boolean;
  className?: string;
}

export function AsyncState({
  state,
  loadingLabel,
  loadingVariant,
  emptyTitle,
  emptyDescription,
  emptyAction,
  filteredEmptyTitle,
  filteredEmptyDescription,
  filteredEmptyAction,
  errorTitle,
  errorDescription,
  retryLabel,
  onRetry,
  framed = false,
  className,
}: AsyncStateProps) {
  const surface = cn(framed && 'rounded-xl border border-border bg-card', className);

  if (state === 'loading') {
    return <LoadingSkeleton loadingLabel={loadingLabel} variant={loadingVariant} className={surface} />;
  }

  if (state === 'error') {
    return (
      <Empty role="alert" data-feedback-scope="page" className={cn('min-h-48 md:p-8', surface)}>
        <EmptyHeader>
          <EmptyMedia variant="danger">
            <AlertCircle aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>{errorTitle}</EmptyTitle>
          {errorDescription ? <EmptyDescription>{errorDescription}</EmptyDescription> : null}
        </EmptyHeader>
        {onRetry ? (
          <EmptyContent>
            <Button type="button" variant="outline" onClick={onRetry}>
              <RotateCw aria-hidden="true" />
              {retryLabel}
            </Button>
          </EmptyContent>
        ) : null}
      </Empty>
    );
  }

  const isFiltered = state === 'filtered-empty';
  const title = isFiltered ? filteredEmptyTitle : emptyTitle;
  const description = isFiltered ? filteredEmptyDescription : emptyDescription;
  const action = isFiltered ? filteredEmptyAction : emptyAction;
  const Icon = isFiltered ? SearchX : Inbox;

  return (
    <Empty
      role="status"
      aria-label={title}
      className={cn('min-h-48 md:p-8', surface)}
    >
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description ? <EmptyDescription>{description}</EmptyDescription> : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}
