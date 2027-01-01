import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  "inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium ring-offset-background transition-[background-color,color,border-color,box-shadow] aria-[pressed=true]:ring-1 aria-[pressed=true]:ring-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 active:bg-primary/80 active:shadow-none',
        destructive:
          'bg-destructive text-destructive-foreground hover:bg-destructive/90 active:bg-destructive/80',
        outline:
          'border border-button bg-card text-ink hover:bg-accent hover:text-accent-foreground active:bg-surface-pressed',
        secondary:
          'bg-secondary text-ink hover:bg-surface-pressed active:bg-surface-pressed/80',
        auth: 'auth-login-primary-action font-semibold text-white',
        ghost: 'hover:bg-accent hover:text-accent-foreground active:bg-surface-pressed',
        link: 'text-link underline-offset-4 hover:underline',
      },
      size: {
        default: 'min-h-11 px-4 py-2 [@media(pointer:fine)]:min-h-9 [@media(pointer:fine)]:py-1',
        sm: 'min-h-11 gap-1.5 px-3 [@media(pointer:fine)]:min-h-8',
        lg: 'h-11 px-8',
        xl: 'h-12 px-6 text-base',
        icon: 'size-11 [@media(pointer:fine)]:size-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  'data-tooltip'?: string | undefined;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        data-tooltip={size === 'icon' ? props['aria-label'] : undefined}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
