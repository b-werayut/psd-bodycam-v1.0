import type { ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { ToolButton } from './ToolButton';

export function RowActionsMenu({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <ToolButton type="button" aria-label={label} data-tooltip={undefined}>
          <MoreHorizontal aria-hidden="true" />
        </ToolButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuGroup>{children}</DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function RowActionItem({
  icon,
  label,
  reason,
  tone = 'neutral',
  disabled = false,
  onSelect,
}: {
  icon: ReactNode;
  label: string;
  reason?: string;
  tone?: 'neutral' | 'danger';
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <DropdownMenuItem
      data-slot="row-action"
      disabled={disabled}
      className={cn(
        'items-start',
        tone === 'danger' && !disabled
          ? 'text-destructive focus:bg-destructive-soft focus:text-destructive-ink'
          : undefined,
      )}
      onSelect={() => onSelect()}
    >
      <span className="mt-0.5 flex shrink-0">{icon}</span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span>{label}</span>
        {reason ? (
          <span data-slot="row-action-reason" className="text-caption text-muted-foreground">
            {reason}
          </span>
        ) : null}
      </span>
    </DropdownMenuItem>
  );
}
