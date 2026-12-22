import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export type LoadingSkeletonVariant = 'table' | 'page' | 'dashboard' | 'form' | 'detail' | 'map' | 'media';

interface LoadingSkeletonProps {
  loadingLabel: string;
  className?: string | undefined;
  variant?: LoadingSkeletonVariant | undefined;
}

function Rows() {
  return <div className="space-y-3">{Array.from({ length: 5 }, (_, i) => (
    <div key={i} className="flex items-center gap-4 border-b border-border/60 pb-3">
      <Skeleton className="size-9 shrink-0" />
      <div className="flex-1 space-y-2"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-3 w-1/3" /></div>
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
    case 'map':
    case 'media': return <Skeleton className={cn('min-h-48 w-full flex-1 rounded-xl', variant === 'media' && 'aspect-video')} />;
    case 'dashboard': return <div className="space-y-4 xl:space-y-5">
      <div className="grid grid-cols-2 rounded-xl border border-border bg-card md:grid-cols-5 md:py-2">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-3 py-2.5 max-md:first:col-span-2">
            <Skeleton className="size-10 shrink-0" />
            <div className="flex-1 space-y-2"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-6 w-8" /></div>
          </div>
        ))}
      </div>
      {['current', 'history'].map((group) => (
        <div key={group} className="grid gap-4 md:grid-cols-[3fr_2fr] xl:gap-5">
          <div className="space-y-4 rounded-xl border border-border bg-card p-4">
            <Skeleton className="h-5 w-2/5" />
            <Skeleton className={group === 'current' ? 'h-28' : 'h-48'} />
          </div>
          <div className="space-y-4 rounded-xl border border-border bg-card p-4">
            <Skeleton className="h-5 w-2/5" />
            <div className={cn('grid gap-3', group === 'current' && 'grid-cols-2')}>
              {Array.from({ length: group === 'current' ? 4 : 3 }, (_, i) => <Skeleton key={i} className="h-14" />)}
            </div>
          </div>
        </div>
      ))}
      <div className="grid grid-cols-2 gap-4 rounded-xl border border-border bg-card p-4 md:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="space-y-2"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-6 w-1/2" /></div>
        ))}
      </div>
    </div>;
    case 'detail': return <div className="grid gap-4 lg:grid-cols-2"><Panel /><div className="rounded-xl border border-border bg-card p-4"><Form /></div></div>;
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
