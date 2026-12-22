import { Camera, Search, TriangleAlert } from 'lucide-react';
import { useMemo, useState, type DragEvent, type ReactNode } from 'react';

import { LoadingSkeleton } from '@/components/command-center/LoadingSkeleton';
import { CameraGroupHeading } from '@/components/status/CameraGroupHeading';
import { DeviceStateBadge } from '@/components/status/DeviceStateBadge';
import { DeviceStateFilter, type DeviceStateFilterValue } from '@/components/status/DeviceStateFilter';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';
import { wallCameraBlocker, type WallSlots } from '../liveWall';
import type { WallDevice } from '../streaming.api';

export const WALL_CAMERA_MIME = 'application/x-bodycam-device';
const rank = { online: 0, unknown: 1, offline: 2 };

export function LiveWallCameraList({ devices, isLoading, error, onRetry, slots, onPick, selectedIndex, children }: {
  devices: readonly WallDevice[] | undefined;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  slots: WallSlots;
  onPick: (code: string) => void;
  selectedIndex?: number;
  children?: ReactNode;
}) {
  const { t } = useLanguage();
  const [search, setSearch] = useState('');
  const [state, setState] = useState<DeviceStateFilterValue>('all');
  const available = useMemo(() => (devices ?? []).filter((device) => device.status !== 4 || slots.includes(device.deviceCode)), [devices, slots]);
  const cameras = useMemo(() => {
    const term = search.trim().toLowerCase();
    return available.filter((device) =>
      (state === 'all' || device.platformState === state) &&
      (!term || device.deviceCode.toLowerCase().includes(term) || (device.name ?? '').toLowerCase().includes(term)),
    ).sort((a, b) => rank[a.platformState] - rank[b.platformState] || (a.name ?? a.deviceCode).localeCompare(b.name ?? b.deviceCode, 'th'));
  }, [available, search, state]);
  const filtered = state !== 'all' || Boolean(search.trim());

  const drag = (event: DragEvent<HTMLButtonElement>, code: string) => {
    event.dataTransfer.setData(WALL_CAMERA_MIME, code);
    event.dataTransfer.effectAllowed = 'move';
  };

  return (
    <aside aria-label={t('liveWall.list.title')} className="flex h-full flex-col overflow-y-auto border-border bg-card short-landscape:grid short-landscape:grid-cols-[minmax(264px,2fr)_3fr] short-landscape:grid-rows-[auto_1fr] lg:border-r">
      <div className="shrink-0 border-b border-border px-3 py-3 short-panel:py-2 short-landscape:border-b-0 xl:px-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">{selectedIndex === undefined ? t('liveWall.list.title') : t('liveWall.pick', { n: selectedIndex + 1 })}</h2>
          {devices ? <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{t('liveWall.list.count', { online: available.filter((device) => device.platformState === 'online').length, total: available.length })}</span> : null}
        </div>
        <div className="relative mt-2">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" className="bg-background pl-9" aria-label={t('liveWall.list.search')} placeholder={t('liveWall.list.searchPlaceholder')} value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        <div className="mt-2"><DeviceStateFilter value={state} onValueChange={setState} disabled={isLoading} /></div>
        {available.some((device) => !wallCameraBlocker(device)) ? <p className="mt-2 text-xs leading-5 text-muted-foreground max-lg:hidden">{t('liveWall.list.hint')}</p> : null}
        {filtered ? <div className="mt-1 flex items-center justify-between gap-2">
          <p aria-live="polite" className="text-xs tabular-nums text-muted-foreground">{t('tracking.list.count', { shown: cameras.length, total: available.length })}</p>
          <Button type="button" variant="ghost" size="sm" className="px-2 text-xs" onClick={() => { setSearch(''); setState('all'); }}>{t('liveWall.list.clearFilters')}</Button>
        </div> : null}
      </div>
      <div className="min-h-32 flex-1 overflow-y-auto overscroll-contain px-2 py-1 short-panel:flex-none short-panel:overflow-visible short-panel:py-0 short-landscape:col-start-2 short-landscape:row-span-2 short-landscape:row-start-1 short-landscape:min-h-0 short-landscape:overflow-y-auto short-landscape:border-l short-landscape:border-border">
        {error ? (
          <Alert variant="destructive"><TriangleAlert aria-hidden="true" /><AlertTitle>{t('liveWall.devicesFailed')}</AlertTitle><AlertDescription>{error}</AlertDescription><Button type="button" variant="outline" size="sm" className="mt-3" onClick={onRetry}>{t('common.retry')}</Button></Alert>
        ) : isLoading ? <LoadingSkeleton loadingLabel={t('common.loading')} /> : cameras.length === 0 ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">{t(filtered ? 'liveWall.list.empty' : 'liveWall.list.none')}</p>
        ) : (
          <>
            <CameraGroupHeading as="h3" count={cameras.length} className="px-2" />
            <ul className="divide-y divide-border">
              {cameras.map((device) => {
                const blocker = wallCameraBlocker(device);
                const slot = slots.indexOf(device.deviceCode);
                return (
                  <li key={device.id}>
                    <button type="button" disabled={Boolean(blocker)} draggable={!blocker}
                      onDragStart={(event) => drag(event, device.deviceCode)} onClick={() => onPick(device.deviceCode)}
                      className={cn(
                        'my-0.5 flex w-full flex-col rounded-md px-2 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed motion-reduce:transition-none',
                        !blocker && 'cursor-grab hover:bg-muted active:cursor-grabbing',
                        slot !== -1 && 'bg-accent hover:bg-accent',
                        slot === selectedIndex && 'ring-1 ring-inset ring-primary',
                      )}>
                      <span className="flex w-full items-start gap-2.5">
                        <span className={cn('mt-1 grid size-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground',
                          slot !== -1 ? 'bg-primary text-primary-foreground' : !blocker && 'text-ink')}>
                          <Camera aria-hidden="true" className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex min-w-0 items-start justify-between gap-2">
                            <span className="min-w-0 truncate text-control font-semibold leading-5" title={device.name ?? device.deviceCode}>{device.name?.trim() || device.deviceCode}</span>
                            <DeviceStateBadge state={device.platformState} />
                          </span>
                          <span className="flex items-center justify-between gap-1 text-xs leading-5">
                            <span className="min-w-0 truncate tabular-nums text-muted-foreground">{device.deviceCode} · Bodycam</span>
                            {slot !== -1 ? <span className="inline-flex shrink-0 whitespace-nowrap font-semibold text-link">{t('liveWall.list.onScreen', { n: slot + 1 })}</span> : null}
                          </span>
                        </span>
                      </span>
                      {blocker ? <span className="pl-[42px] text-xs leading-5 text-muted-foreground">{t(blocker)}</span> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
      {children}
    </aside>
  );
}
