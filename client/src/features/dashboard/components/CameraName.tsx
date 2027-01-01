import { normalizedDeviceName } from '@/lib/deviceName';

export function CameraName({ name, code }: { name: string | null; code: string }) {
  const label = normalizedDeviceName(name);

  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 [overflow-wrap:anywhere] xl:flex-nowrap">
      <span title={label ?? undefined} className="line-clamp-2 min-w-0 text-control font-semibold text-ink">{label || code}</span>
      {label && <span className="shrink-0 text-caption tabular-nums text-muted-foreground">{code}</span>}
    </div>
  );
}
