import { forwardRef, type ComponentPropsWithoutRef } from 'react';

import { cn } from '@/lib/utils';

type SwitchProps = Omit<ComponentPropsWithoutRef<'button'>, 'type' | 'role' | 'onClick'> & {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
};

export const Switch = forwardRef<HTMLButtonElement, SwitchProps>(
  ({ checked, onCheckedChange, className, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'group/switch relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full bg-input p-0.5 transition-colors after:absolute after:-inset-1 aria-checked:bg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none [@media(pointer:coarse)]:after:-inset-3 dark:aria-checked:bg-link',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className="size-4 rounded-full bg-card shadow-sm transition-transform group-aria-checked/switch:translate-x-4 motion-reduce:transition-none"
      />
    </button>
  ),
);
Switch.displayName = 'Switch';
