import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

const alertVariants = cva(
  'relative grid w-full items-start gap-x-3 rounded-lg border px-4 py-3 text-control has-[>svg]:grid-cols-[1rem_minmax(0,1fr)] [&:has(>svg)>*:not(svg)]:col-start-2 [&>svg]:row-span-2 [&>svg]:mt-0.5 [&>svg]:size-4',
  {
    variants: {
      variant: {
        default: 'border-border bg-card text-foreground [&>svg]:text-muted-foreground',
        info: 'border-info/25 bg-info-soft text-foreground [&>svg]:text-info-ink',
        success: 'border-success/30 bg-success-soft text-foreground [&>svg]:text-success-ink',
        warning: 'border-warning/45 bg-warning-soft text-foreground [&>svg]:text-warning-foreground',
        destructive:
          'border-destructive/35 bg-destructive/5 text-destructive-ink dark:bg-destructive/10 [&>svg]:text-destructive-ink',
      },
      feedbackScope: {
        form: 'py-3',
        page: 'py-4',
        operational: 'py-3',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export type AlertVariant = NonNullable<VariantProps<typeof alertVariants>['variant']>;

const Alert = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof alertVariants>
>(({ className, variant, feedbackScope, ...props }, ref) => (
  <div
    ref={ref}
    role="alert"
    data-feedback-scope={feedbackScope ?? undefined}
    className={cn(alertVariants({ variant, feedbackScope }), className)}
    {...props}
  />
));
Alert.displayName = 'Alert';

const AlertTitle = React.forwardRef<HTMLParagraphElement, React.HTMLAttributes<HTMLParagraphElement>>(
  ({ className, ...props }, ref) => (
    <p ref={ref} data-slot="alert-title" className={cn('font-semibold', className)} {...props} />
  ),
);
AlertTitle.displayName = 'AlertTitle';

const AlertDescription = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} data-slot="alert-description" className={cn('min-w-0 [overflow-wrap:anywhere]', className)} {...props} />
  ),
);
AlertDescription.displayName = 'AlertDescription';

export { Alert, AlertTitle, AlertDescription };
