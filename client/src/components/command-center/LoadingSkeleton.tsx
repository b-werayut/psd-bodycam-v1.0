import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export type LoadingSkeletonVariant = 'table' | 'page' | 'dashboard' | 'form' | 'detail' | 'map' | 'media' | 'auth';

interface LoadingSkeletonProps {
  loadingLabel: string;
  className?: string;
  variant?: LoadingSkeletonVariant;
}

function Rows() {
  return <div className="space-y-4">{Array.from({ length: 5 }, (_, i) => (
    <div key={i} className="flex items-center gap-4 border-b border-border/50 pb-4">
      <Skeleton className="size-9 shrink-0" />
      <div className="flex-1 space-y-2"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-3 w-1/3" /></div>
      <Skeleton className="h-5 w-16" />
    </div>
  ))}</div>;
}

function Form() {
  return <div className="space-y-5">{Array.from({ length: 4 }, (_, i) => (
    <div key={i} className="space-y-2"><Skeleton className="h-3 w-24" /><Skeleton className="h-11 w-full" /></div>
  ))}</div>;
}

function Panel({ className }: { className?: string }) {
  return <div className={cn('space-y-5 rounded-xl border border-border bg-card p-5', className)}>
    <Skeleton className="h-5 w-2/5" /><Rows />
  </div>;
}

function Content({ variant }: { variant: LoadingSkeletonVariant }) {
  switch (variant) {
    case 'table': return <Rows />;
    case 'form': return <div className="max-w-3xl"><Form /></div>;
    case 'auth': return <div className="mx-auto w-full max-w-[430px] rounded-2xl border border-border bg-card p-8"><Skeleton className="mx-auto mb-8 h-12 w-36" /><Form /></div>;
    case 'map':
    case 'media': return <div className="grid min-h-80 flex-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
      <div className="hidden rounded-xl border border-border bg-card p-5 lg:block"><Form /><div className="mt-6"><Rows /></div></div>
      <div className={cn('grid min-h-80 gap-4', variant === 'media' && 'grid-cols-2 grid-rows-2')}>
        {Array.from({ length: variant === 'media' ? 4 : 1 }, (_, i) => <Skeleton key={i} className="min-h-36 h-full w-full rounded-xl" />)}
      </div>
    </div>;
    case 'dashboard': return <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 rounded-lg border border-border bg-card p-4"><Skeleton className="size-10 shrink-0" /><div className="flex-1 space-y-2"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-6 w-8" /></div></div>
      ))}</div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-5 rounded-xl border border-border bg-card p-5"><Skeleton className="h-5 w-2/5" /><Skeleton className="h-72 w-full" /></div>
        <div className="space-y-4"><Panel /><div className="grid grid-cols-2 gap-3">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-16" />)}</div></div>
      </div><Skeleton className="h-28 w-full rounded-xl" />
    </div>;
    case 'detail': return <div className="grid gap-4 lg:grid-cols-2"><Panel /><div className="rounded-xl border border-border bg-card p-5"><Form /></div></div>;
    case 'page': return <div className="space-y-6"><div className="space-y-3"><Skeleton className="h-8 w-48" /><Skeleton className="h-4 w-2/3" /></div><Skeleton className="h-11 w-full" /><Panel /></div>;
  }
}

export function LoadingSkeleton({ loadingLabel, className, variant = 'table' }: LoadingSkeletonProps) {
  return (
    <div
      role="status"
      aria-label={loadingLabel}
      aria-busy="true"
      data-loading-layout={variant}
      className={cn('flex min-h-0 min-w-0 flex-col gap-3 p-5', className)}
    >
      <span className="sr-only">{loadingLabel}</span>
      <div aria-hidden="true" className="flex min-h-0 flex-1 flex-col"><Content variant={variant} /></div>
    </div>
  );
}
