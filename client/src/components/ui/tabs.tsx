import * as React from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';

import { cn } from '@/lib/utils';
import { Badge } from './badge';

const Tabs = TabsPrimitive.Root;

export type TabsVariant = 'segmented' | 'underline' | 'rail';

const WRAPPED_LIST =
  'max-sm:grid max-sm:w-full max-sm:grid-cols-6 max-sm:[&>*]:col-span-2 max-sm:[&>*]:gap-1 max-sm:[&>*]:px-1 max-[359px]:[&>*]:text-caption max-sm:[&:has(>:nth-child(4):last-child)>*]:col-span-3 max-sm:[&:has(>:nth-child(5):last-child)>:nth-child(n+4)]:col-span-3';

const LIST_VARIANT: Record<TabsVariant, string> = {
  segmented: 'inline-flex w-max items-center rounded-lg bg-muted p-0.5 text-muted-foreground',
  underline: 'flex w-max min-w-full items-center gap-6 border-b border-border text-muted-foreground',
  rail: 'flex w-full flex-col gap-0.5 text-muted-foreground',
};

const TRIGGER_VARIANT: Record<TabsVariant, string> = {
  segmented:
    'rounded-md px-3 py-1 hover:text-ink data-[state=active]:bg-card data-[state=active]:text-ink data-[state=active]:shadow-sm dark:data-[state=active]:bg-surface-pressed [@media(pointer:fine)]:min-h-8',
  underline:
    'relative rounded-sm px-0.5 pb-2.5 pt-1.5 after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-primary after:opacity-0 after:transition-opacity hover:text-ink data-[state=active]:text-ink data-[state=active]:after:opacity-100 dark:after:bg-link [@media(pointer:coarse)]:min-w-11 [@media(pointer:fine)]:min-h-9',
  rail:
    'w-full justify-between rounded-md px-3 py-1.5 text-left hover:bg-muted hover:text-foreground data-[state=active]:bg-accent data-[state=active]:text-accent-foreground [@media(pointer:fine)]:min-h-9',
};

function useVisibleActiveTab() {
  const stripRef = React.useRef<HTMLDivElement>(null);
  const shownRef = React.useRef<{ tab: HTMLElement; stripWidth: number } | null>(null);
  React.useEffect(() => {
    const strip = stripRef.current;
    const active = strip?.querySelector<HTMLElement>('[data-state="active"]') ?? null;
    if (!strip || !active) return;
    if (shownRef.current?.tab === active && shownRef.current.stripWidth === strip.scrollWidth) return;
    shownRef.current = { tab: active, stripWidth: strip.scrollWidth };
    strip.scrollLeft = active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2;
  });
  return stripRef;
}

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List> & { variant?: TabsVariant; wrap?: boolean }
>(({ className, variant = 'segmented', wrap = false, ...props }, ref) => {
  const stripRef = useVisibleActiveTab();
  return (
    <div ref={stripRef} className="scrollbar-none relative -mb-px max-w-full overflow-x-auto overscroll-x-contain pb-px">
      <TabsPrimitive.List ref={ref} className={cn(LIST_VARIANT[variant], wrap && WRAPPED_LIST, className)} {...props} />
    </div>
  );
});
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger> & { variant?: TabsVariant }
>(({ className, variant = 'segmented', ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      'group/tab inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 whitespace-nowrap text-control font-medium transition-[color,background-color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none',
      TRIGGER_VARIANT[variant],
      className,
    )}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

function TabCount({ children, tone = 'neutral' }: {
  children: React.ReactNode;
  tone?: 'neutral' | 'warning' | 'attention';
}) {
  return (
    <Badge
      variant={tone}
      className={cn(tone === 'neutral' && 'bg-foreground/[0.06] group-data-[state=active]/tab:text-ink dark:bg-foreground/10')}
    >
      {children}
    </Badge>
  );
}

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      'mt-4 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
      className,
    )}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent, TabCount };
