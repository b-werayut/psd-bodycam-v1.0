import { Camera, Search, TriangleAlert } from 'lucide-react';
import { useMemo, useState, type DragEvent, type ReactNode } from 'react';

import { LoadingSkeleton } from '@/components/command-center/LoadingSkeleton';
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

export function LiveWallCameraList({ devices, isLoading, error, onRetry, slots, onPick, children }: {
  devices: readonly WallDevice[] | undefined;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  slots: WallSlots;
  onPick: (code: string) => void;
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
    <aside aria-label={t('liveWall.list.title')} className="flex max-h-[60dvh] shrink-0 flex-col border-b border-border bg-card lg:h-full lg:max-h-none lg:w-80 lg:border-b-0 lg:border-r">
      <div className="shrink-0 px-4 py-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-subheading font-semibold">{t('liveWall.list.title')}</h2>
          {devices ? <span className="text-xs tabular-nums text-muted-foreground">{t('liveWall.list.count', { online: available.filter((device) => device.platformState === 'online').length, total: available.length })}</span> : null}
        </div>
        <div className="relative mt-2">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" className="pl-9" aria-label={t('liveWall.list.search')} placeholder={t('liveWall.list.searchPlaceholder')} value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        <div className="mt-2"><DeviceStateFilter value={state} onValueChange={setState} disabled={isLoading} /></div>
        {available.some((device) => !wallCameraBlocker(device)) ? <p className="mt-2 text-xs leading-5 text-muted-foreground">{t('liveWall.list.hint')}</p> : null}
        {filtered ? <div className="mt-1 flex items-center justify-between gap-2">
          <p aria-live="polite" className="text-xs tabular-nums text-muted-foreground">{t('tracking.list.count', { shown: cameras.length, total: available.length })}</p>
          <Button type="button" variant="ghost" size="sm" className="px-2 text-xs" onClick={() => { setSearch(''); setState('all'); }}>{t('liveWall.list.clearFilters')}</Button>
        </div> : null}
        {!isLoading && !error && cameras.length > 0 ? <div className="mt-3 flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold">{t(filtered ? 'tracking.list.label' : 'liveWall.list.group')}</h3>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{t('tracking.directory.count', { n: cameras.length })}</span>
        </div> : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
        {error ? (
          <Alert variant="destructive"><TriangleAlert aria-hidden="true" /><AlertTitle>{t('liveWall.devicesFailed')}</AlertTitle><AlertDescription>{error}</AlertDescription><Button type="button" variant="outline" size="sm" className="mt-3" onClick={onRetry}>{t('common.retry')}</Button></Alert>
        ) : isLoading ? <LoadingSkeleton loadingLabel={t('common.loading')} /> : cameras.length === 0 ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">{t(filtered ? 'liveWall.list.empty' : 'liveWall.list.none')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {cameras.map((device) => {
              const blocker = wallCameraBlocker(device);
              const slot = slots.indexOf(device.deviceCode);
              return (
                <li key={device.id}>
                  <button type="button" disabled={Boolean(blocker)} draggable={!blocker}
                    onDragStart={(event) => drag(event, device.deviceCode)} onClick={() => onPick(device.deviceCode)}
                    className={cn('flex w-full flex-col overflow-hidden rounded-lg border border-input bg-card text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed motion-reduce:transition-none', slot !== -1 && 'border-primary/50 bg-primary/5', !blocker && 'cursor-grab hover:bg-accent active:cursor-grabbing')}>
                    <span className="flex w-full items-start gap-2 px-3 py-2">
                      <Camera aria-hidden="true" className="mt-1 size-5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-start justify-between gap-2">
                          <span className="min-w-0 truncate text-control font-semibold leading-5" title={device.name ?? device.deviceCode}>{device.name?.trim() || device.deviceCode}</span>
                          <DeviceStateBadge state={device.platformState} />
                        </span>
                        <span className="mt-1 flex items-center justify-between gap-2 text-xs leading-5">
                          <span className="min-w-0 truncate tabular-nums text-muted-foreground">{device.deviceCode} · Bodycam</span>
                          {slot !== -1 ? <span className="inline-flex shrink-0 rounded-md bg-primary/10 px-2 font-semibold text-primary">{t('liveWall.list.onScreen', { n: slot + 1 })}</span> : null}
                        </span>
                      </span>
                    </span>
                    {blocker ? <span className="block w-full border-t border-border/60 bg-muted/60 px-3 py-2 text-xs leading-5 text-muted-foreground">{t(blocker)}</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {children}
    </aside>
  );
}
