import type { ReactNode } from 'react';

export interface PageTransitionProps {
  transitionKey: string;
  disabled?: boolean;
  children: ReactNode;
}

export function PageTransition({ transitionKey, disabled = false, children }: PageTransitionProps) {
  if (disabled) {
    return <>{children}</>;
  }

  return <div key={transitionKey} className="h-full">{children}</div>;
}
