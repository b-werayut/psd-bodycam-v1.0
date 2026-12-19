import { Fragment, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface PageTransitionProps {
  transitionKey: string;
  className?: string | undefined;
  children: ReactNode;
}

export function PageTransition({ transitionKey, className, children }: PageTransitionProps) {
  const nativeTransitions = typeof document !== 'undefined' && typeof document.startViewTransition === 'function';
  return (
    <div key={nativeTransitions ? 'layout' : transitionKey} className={cn('page-content-entry h-full min-w-0', className)}>
      <Fragment key={transitionKey}>{children}</Fragment>
    </div>
  );
}
