import { cn } from '@/lib/utils';

export const overlayFade = cn(
  'motion-safe:data-[state=open]:animate-in motion-safe:data-[state=closed]:animate-out',
  'data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 duration-base',
);

export const floatingPanel = cn(
  'z-popover max-w-[calc(100vw-1rem)] overscroll-contain rounded-xl border border-border bg-popover text-popover-foreground shadow-md outline-none',
  overlayFade,
);
