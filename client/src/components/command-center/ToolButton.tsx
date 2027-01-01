import * as React from 'react';

import { Button, type ButtonProps } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const TOOL_TONE = {
  neutral: 'text-muted-foreground',
  view: 'text-link hover:text-link',
  danger: 'text-destructive hover:bg-destructive-soft hover:text-destructive-ink',
} as const;

export type ToolTone = keyof typeof TOOL_TONE;

export interface ToolButtonProps extends Omit<ButtonProps, 'variant' | 'size'> {
  tone?: ToolTone;
  disabledReason?: string | undefined;
}

const ToolButton = React.forwardRef<HTMLButtonElement, ToolButtonProps>(
  ({ tone = 'neutral', disabledReason, className, ...props }, ref) => {
    const explained = props.disabled && disabledReason;
    return (
      <Button
        ref={ref}
        variant="ghost"
        size="icon"
        className={cn(
          'disabled:text-muted-foreground [@media(pointer:fine)]:size-8',
          TOOL_TONE[tone],
          explained && 'disabled:pointer-events-auto disabled:hover:bg-transparent',
          className,
        )}
        {...(explained ? { title: disabledReason, 'data-tooltip': undefined } : {})}
        {...props}
      />
    );
  },
);
ToolButton.displayName = 'ToolButton';

export { ToolButton };
