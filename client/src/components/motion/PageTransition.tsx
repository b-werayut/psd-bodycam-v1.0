import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface PageTransitionProps {
  transitionKey: string;
  className?: string | undefined;
  children: ReactNode;
}

export function PageTransition({ transitionKey, className, children }: PageTransitionProps) {
  const nativeTransitions = typeof document !== 'undefined' && typeof document.startViewTransition === 'function';
  return (
    <div key={transitionKey} className={cn('h-full min-w-0', !nativeTransitions && 'page-transition-fallback', className)}>
      {children}
    </div>
  );
}
