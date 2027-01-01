import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export type LoadingSkeletonVariant = 'table' | 'page' | 'dashboard' | 'form' | 'detail' | 'map' | 'media';

interface LoadingSkeletonProps {
  loadingLabel: string;
  className?: string | undefined;
  variant?: LoadingSkeletonVariant | undefined;
}

function Rows({ count = 6 }: { count?: number }) {
  return <div className="divide-y divide-border">{Array.from({ length: count }, (_, i) => (
    <div key={i} className="flex items-center gap-6 py-3.5 first:pt-0">
      <div className="flex-1 space-y-2"><Skeleton className="h-3 w-3/5" /><Skeleton className="h-3 w-1/3" /></div>
      <Skeleton className="hidden h-3 w-1/5 sm:block" />
      <Skeleton className="h-5 w-16" />
    </div>
  ))}</div>;
}

function Form() {
  return <div className="space-y-4">{Array.from({ length: 4 }, (_, i) => (
    <div key={i} className="space-y-2"><Skeleton className="h-3 w-24" /><Skeleton className="h-11 w-full [@media(pointer:fine)]:h-9" /></div>
  ))}</div>;
}

function Panel({ className }: { className?: string }) {
  return <div className={cn('space-y-4 rounded-xl border border-border bg-card p-4', className)}>
    <Skeleton className="h-5 w-2/5" /><Rows />
  </div>;
}

function Content({ variant }: { variant: LoadingSkeletonVariant }) {
  switch (variant) {
    case 'table': return <Rows />;
    case 'form': return <div className="max-w-3xl"><Form /></div>;
    case 'map': return <Skeleton className="min-h-48 w-full flex-1 rounded-xl" />;
    case 'media': return <Skeleton className="aspect-video min-h-48 w-full flex-1 rounded-none bg-media-raised [--skeleton-highlight:var(--media-line)]" />;
    case 'dashboard': return <div className="flex flex-1 flex-col gap-4">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex h-[74px] flex-col justify-center gap-2.5 bg-card px-4 max-md:first:col-span-2">
            <Skeleton className="h-3 w-2/3" /><Skeleton className="h-5 w-10" />
          </div>
        ))}
      </div>
      {['current', 'history'].map((group) => (
        <div key={group} className="grid gap-4 md:flex-1 md:grid-cols-[3fr_2fr]">
          {['main', 'side'].map((side) => (
            <div key={side} className="space-y-5 rounded-xl border border-border bg-card p-4">
              <Skeleton className="h-4 w-2/5" />
              <Rows count={4} />
            </div>
          ))}
        </div>
      ))}
    </div>;
    case 'detail': return <div className="grid overflow-hidden rounded-xl border border-border bg-card lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="space-y-5 p-4 sm:p-5"><Skeleton className="h-4 w-1/4" /><Rows /></div>
      <div className="border-t border-border p-4 lg:border-l lg:border-t-0"><Skeleton className="h-80 rounded-lg sm:h-96 lg:h-[36rem]" /></div>
    </div>;
    case 'page': return <div className="space-y-4"><div className="space-y-3"><Skeleton className="h-8 w-48" /><Skeleton className="h-4 w-2/3" /></div><Skeleton className="h-11 w-full [@media(pointer:fine)]:h-9" /><Panel /></div>;
  }
}

export function LoadingSkeleton({ loadingLabel, className, variant = 'table' }: LoadingSkeletonProps) {
  return (
    <div
      role="status"
      aria-label={loadingLabel}
      aria-busy="true"
      data-loading-layout={variant}
      className={cn('flex min-h-0 min-w-0 flex-col gap-3 p-4', (variant === 'dashboard' || variant === 'map' || variant === 'media') && 'p-0', className)}
    >
      <span className="sr-only">{loadingLabel}</span>
      <div aria-hidden="true" className="flex min-h-0 flex-1 flex-col"><Content variant={variant} /></div>
    </div>
  );
}
