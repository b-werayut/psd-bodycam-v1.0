import { Camera, RotateCw, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

import { LoadingSkeleton } from '@/components/command-center/LoadingSkeleton';
import { CameraGroupHeading } from '@/components/status/CameraGroupHeading';
import { DeviceStateFilter, type DeviceStateCounts, type DeviceStateFilterValue } from '@/components/status/DeviceStateFilter';
import { DeviceStateBadge } from '@/components/status/DeviceStateBadge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from '@/components/ui/empty';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SearchInput } from '@/components/ui/search-input';
import { useLanguage } from '@/i18n/useLanguage';
import { normalizedDeviceName } from '@/lib/deviceName';
import { cn } from '@/lib/utils';
import type { LiveDevice } from '../liveMerge';
import { TrackingViewSwitch } from './TrackingViewSwitch';

interface CameraDirectoryPanelProps {
  devices: readonly LiveDevice[];
  total: number;
  counts: DeviceStateCounts;
  search: string;
  onSearch: (value: string) => void;
  state: DeviceStateFilterValue;
  onState: (value: DeviceStateFilterValue) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onCloseDetails: () => void;
  inDialog?: boolean;
  isPending: boolean;
  failed: boolean;
  onRetry: () => void;
  unlocatedDetails: (device: LiveDevice) => ReactNode;
}

export function CameraDirectoryPanel(props: CameraDirectoryPanelProps) {
  const { t } = useLanguage();
  const unavailable = props.isPending || props.failed;
  return (
    <div aria-busy={props.isPending} className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-card">
      <div className="flex shrink-0 flex-col gap-3 border-b border-border p-4">
        <div data-slot="directory-heading" className="flex flex-col gap-0.5">
          <p aria-hidden="true" className="text-subheading font-semibold text-ink lg:text-heading">{t('navigation.tracking')}</p>
          <p className="text-caption text-muted-foreground">{t('tracking.directory.description')}</p>
        </div>
        <TrackingViewSwitch current="live" />
        <SearchInput value={props.search} onChange={(event) => props.onSearch(event.target.value)} disabled={unavailable}
          aria-label={t('tracking.list.search')} placeholder={t('tracking.list.searchPlaceholder')} />
        <DeviceStateFilter value={props.state} onValueChange={props.onState} disabled={unavailable} counts={unavailable ? null : props.counts} />
      </div>
      <p className="sr-only" aria-live="polite">{unavailable ? '' : t('tracking.list.count', { shown: props.devices.length, total: props.total })}</p>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4 [@media(max-height:600px)]:flex-none [@media(max-height:600px)]:overflow-visible">
        {props.isPending ? <LoadingSkeleton loadingLabel={t('common.loading')} /> : props.failed ? (
          <Empty className="px-1 py-8"><EmptyHeader>
            <EmptyMedia variant="danger"><TriangleAlert aria-hidden="true" /></EmptyMedia>
            <EmptyDescription>{t('tracking.list.loadFailed')}</EmptyDescription>
            <Button type="button" variant="outline" size="sm" onClick={props.onRetry}>
              <RotateCw aria-hidden="true" />{t('tracking.retry')}
            </Button>
          </EmptyHeader></Empty>
        ) : props.devices.length === 0 ? (
          <Empty className="px-1 py-8"><EmptyHeader>
            <EmptyMedia variant="icon"><Camera aria-hidden="true" /></EmptyMedia>
            <EmptyDescription>{t(props.total === 0 ? 'tracking.list.empty' : 'tracking.list.noMatch')}</EmptyDescription>
          </EmptyHeader></Empty>
        ) : (
          <>
            <CameraGroupHeading count={props.devices.length} className="px-2" />
            <ul aria-label={t('tracking.list.label')} className="divide-y divide-border border-b border-border">
              {props.devices.map((device) => {
                const selected = device.id === props.selectedId;
                const name = normalizedDeviceName(device.name) ?? device.deviceCode;
                const code = `${t('tracking.card.code', { code: device.deviceCode })} · Bodycam`;
                const unlocated = device.lat === null || device.lng === null;
                const label = t(unlocated ? 'tracking.popup.label' : 'tracking.card.viewOnMap', { code: device.deviceCode });
                const row = (
                    <button
                      type="button"
                      aria-label={label}
                      aria-pressed={selected}
                      onClick={unlocated ? undefined : () => props.onSelect(device.id)}
                      className={cn(
                        'flex w-full flex-col rounded-md px-2 py-2 text-left transition-colors motion-reduce:transition-none',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                        selected ? 'bg-accent' : 'hover:bg-muted',
                      )}
                    >
                      <span className="flex w-full min-w-0 items-start justify-between gap-2">
                        <span className="line-clamp-2 min-w-0 break-words text-control font-semibold text-ink" title={name}>{name}</span>
                        <DeviceStateBadge tint="never" state={device.platformState} className="mt-px" />
                      </span>
                      <span className="w-full truncate text-caption tabular-nums text-muted-foreground" title={code}>{code}</span>
                    </button>
                );
                return (
                  <li key={device.id} className="py-0.5">
                    {unlocated ? (
                      <Popover open={selected} onOpenChange={(open) => open ? props.onSelect(device.id) : props.onCloseDetails()}>
                        <PopoverTrigger asChild>{row}</PopoverTrigger>
                        <PopoverContent aria-label={label} side={props.inDialog ? 'top' : 'right'}
                          sideOffset={props.inDialog ? 8 : 28} collisionPadding={12} hideWhenDetached
                          className="w-fit p-3.5">
                          {props.unlocatedDetails(device)}
                        </PopoverContent>
                      </Popover>
                    ) : row}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
