import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from 'react';

import { cn } from '@/lib/utils';
import { overlayFade } from './overlay-styles';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

const DIALOG_LAYOUT = {
  modal: cn(
    'fixed inset-x-0 bottom-0 z-drawer flex max-h-[92dvh] flex-col gap-4 overflow-y-auto overscroll-contain rounded-t-xl border border-border bg-card p-5 text-card-foreground shadow-lg',
    'sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[calc(100vw-2rem)] sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl',
  ),
  drawer: cn(
    'fixed inset-y-0 left-0 right-auto top-0 z-drawer flex h-dvh w-[min(18rem,88vw)] max-h-none translate-x-0 translate-y-0 flex-col gap-0 overflow-y-auto overscroll-contain rounded-none border-r border-border bg-card p-0 text-card-foreground shadow-lg',
    'sm:left-0 sm:top-0 sm:max-w-[18rem] sm:translate-x-0 sm:translate-y-0 sm:rounded-none',
  ),
} as const;

const DIALOG_MOTION = {
  modal: cn(
    'data-[state=open]:slide-in-from-bottom-2 data-[state=closed]:slide-out-to-bottom-2',
    'sm:data-[state=open]:zoom-in-[0.98] sm:data-[state=closed]:zoom-out-[0.98]',
    'sm:data-[state=open]:slide-in-from-left-1/2 sm:data-[state=closed]:slide-out-to-left-1/2',
    'sm:data-[state=open]:slide-in-from-top-[48%] sm:data-[state=closed]:slide-out-to-top-[48%]',
  ),
  drawer: cn(
    'data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left',
  ),
} as const;

function pressedNotification({ detail }: CustomEvent<{ originalEvent: Event }>): boolean {
  const { target } = detail.originalEvent;
  return target instanceof Element && target.closest('[data-sonner-toaster]') !== null;
}

export interface DialogContentProps
  extends ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  closeLabel: string;
  variant?: 'modal' | 'drawer';
  hideClose?: boolean;
}

export const DialogContent = forwardRef<
  ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, children, closeLabel, variant = 'modal', hideClose = false, onInteractOutside, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className={cn('fixed inset-0 z-drawer-backdrop bg-structural/45 dark:bg-black/60', overlayFade)} />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        DIALOG_LAYOUT[variant],
        overlayFade,
        DIALOG_MOTION[variant],
        className,
      )}
      onInteractOutside={(event) => {
        if (pressedNotification(event)) event.preventDefault();
        else onInteractOutside?.(event);
      }}
      {...props}
    >
      {children}
      {hideClose ? null : <DialogPrimitive.Close
        aria-label={closeLabel}
        className="absolute right-2 top-2 flex size-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none [@media(pointer:fine)]:right-3 [@media(pointer:fine)]:top-3 [@media(pointer:fine)]:size-9"
      >
        <X aria-hidden="true" className="size-4" />
      </DialogPrimitive.Close>}
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
DialogContent.displayName = 'DialogContent';

export function DialogHeader({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div className={cn('flex flex-col gap-1 pr-12', className)} {...props} />;
}

export const DialogTitle = forwardRef<
  ElementRef<typeof DialogPrimitive.Title>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('text-subheading font-semibold text-ink [overflow-wrap:anywhere]', className)}
    {...props}
  />
));
DialogTitle.displayName = 'DialogTitle';

export const DialogDescription = forwardRef<
  ElementRef<typeof DialogPrimitive.Description>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('text-control text-muted-foreground [overflow-wrap:anywhere]', className)}
    {...props}
  />
));
DialogDescription.displayName = 'DialogDescription';

export function DialogFooter({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return (
    <div
      className={cn('flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end', className)}
      {...props}
    />
  );
}
