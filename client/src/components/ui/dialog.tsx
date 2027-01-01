import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { forwardRef, useState, type ComponentPropsWithoutRef, type ElementRef } from 'react';

import { cn } from '@/lib/utils';
import { overlayFade } from './overlay-styles';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

const DIALOG_LAYOUT = {
  modal: cn(
    'fixed inset-x-0 bottom-0 z-drawer flex max-h-[92dvh] flex-col overflow-x-hidden overflow-y-hidden rounded-t-xl border border-border bg-card text-card-foreground shadow-lg outline-none',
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

function pressedAboveDialog({ detail }: CustomEvent<{ originalEvent: Event }>): boolean {
  const { target } = detail.originalEvent;
  return target instanceof Element && target.closest('[data-sonner-toaster], [data-slot="tooltip"]') !== null;
}

export function focusDialogPanel(event: Event) {
  event.preventDefault();
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
}

function focusOrigin(): HTMLElement | null {
  const active = document.activeElement;
  const menuTriggerId = active?.closest('[role="menu"]')?.getAttribute('aria-labelledby');
  const origin = menuTriggerId ? document.getElementById(menuTriggerId) : active;
  return origin instanceof HTMLElement && origin !== document.body ? origin : null;
}

export interface DialogContentProps
  extends ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  closeLabel: string;
  variant?: 'modal' | 'drawer';
  hideClose?: boolean;
}

const DialogPanel = forwardRef<
  ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, children, closeLabel, variant = 'modal', hideClose = false, onInteractOutside, onCloseAutoFocus, ...props }, ref) => {
  const [origin] = useState(focusOrigin);
  return (
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        DIALOG_LAYOUT[variant],
        overlayFade,
        DIALOG_MOTION[variant],
        className,
      )}
      onInteractOutside={(event) => {
        if (pressedAboveDialog(event)) event.preventDefault();
        else onInteractOutside?.(event);
      }}
      onCloseAutoFocus={(event) => {
        onCloseAutoFocus?.(event);
        if (event.defaultPrevented || !origin?.isConnected) return;
        event.preventDefault();
        origin.focus({ preventScroll: true });
      }}
      {...props}
    >
      {children}
      {hideClose ? null : <DialogPrimitive.Close
        aria-label={closeLabel}
        className="absolute right-2 top-2 flex size-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none [@media(pointer:fine)]:right-3 [@media(pointer:fine)]:top-3 [@media(pointer:fine)]:size-8"
      >
        <X aria-hidden="true" className="size-4" />
      </DialogPrimitive.Close>}
    </DialogPrimitive.Content>
  );
});
DialogPanel.displayName = 'DialogPanel';

export const DialogContent = forwardRef<
  ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>((props, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className={cn('fixed inset-0 z-drawer-backdrop bg-structural/40 dark:bg-black/60', overlayFade)} />
    <DialogPanel ref={ref} {...props} />
  </DialogPrimitive.Portal>
));
DialogContent.displayName = 'DialogContent';

export function DialogHeader({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return (
    <div
      data-slot="dialog-header"
      className={cn('flex shrink-0 flex-col gap-1 border-b border-border py-4 pl-5 pr-14', className)}
      {...props}
    />
  );
}

export const DIALOG_FORM = 'flex min-h-0 flex-auto flex-col';

export function DialogBody({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return (
    <div
      data-slot="dialog-body"
      className={cn('min-h-0 flex-auto space-y-4 overflow-y-auto overscroll-contain scroll-py-6 px-5 py-4', className)}
      {...props}
    />
  );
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
      data-slot="dialog-footer"
      className={cn(
        'flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border bg-muted/40 px-5 py-3 max-sm:[&>button]:flex-1',
        className,
      )}
      {...props}
    />
  );
}
