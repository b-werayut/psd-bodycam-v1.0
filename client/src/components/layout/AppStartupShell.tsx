import { BrandMark } from '@/components/BrandMark';

export function AppStartupShell({ label }: { label: string }) {
  return (
    <div className="flex min-h-dvh bg-background">
      <div aria-hidden="true" className="hidden w-[232px] shrink-0 border-r border-sidebar-hover bg-sidebar lg:block">
        <BrandMark />
      </div>
      <div className="min-w-0 flex-1">
        <div aria-hidden="true" className="h-14 border-b border-border bg-card" />
        <div role="status" aria-label={label} aria-busy="true" className="px-4 py-4 text-sm text-muted-foreground sm:px-5 xl:px-6">
          <span aria-hidden="true" className="app-boot-label">{label}</span>
        </div>
      </div>
    </div>
  );
}
