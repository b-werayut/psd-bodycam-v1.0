import { Camera, ChevronRight, RotateCw, Search, TriangleAlert, Video, Wifi, WifiOff } from 'lucide-react';
import { useId, type ReactNode } from 'react';

import { LoadingSkeleton } from '@/components/command-center/LoadingSkeleton';
import { CameraGroupHeading } from '@/components/status/CameraGroupHeading';
import { DeviceStateFilter, type DeviceStateFilterValue } from '@/components/status/DeviceStateFilter';
import { DeviceStateBadge } from '@/components/status/DeviceStateBadge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from '@/components/ui/empty';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useLanguage } from '@/i18n/useLanguage';
import { normalizedDeviceName } from '@/lib/deviceName';
import { cn } from '@/lib/utils';
import type { LiveDevice } from '../liveMerge';
import { TrackingViewSwitch } from './TrackingViewSwitch';

interface CameraDirectoryPanelProps {
  devices: readonly LiveDevice[];
  total: number;
  counts: Readonly<Record<DeviceStateFilterValue, number>>;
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
  const searchId = useId();
  const unavailable = props.isPending || props.failed;
  const summary = [
    { label: t('tracking.summary.total'), value: props.counts.all, icon: Video, tone: 'text-primary' },
    { label: t('tracking.state.online'), value: props.counts.online, icon: Wifi, tone: 'text-success' },
    { label: t('tracking.state.offline'), value: props.counts.offline, icon: WifiOff, tone: 'text-destructive' },
  ];
  return (
    <div aria-busy={props.isPending} className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-card">
      <div className="flex shrink-0 flex-col gap-2 border-b border-border bg-background px-4 py-3 lg:gap-2.5 lg:py-4">
        <div data-slot="directory-heading" className="flex flex-col gap-1">
          <h1 className="text-subheading font-semibold text-ink lg:text-heading">{t('navigation.tracking')}</h1>
          <p className="text-caption leading-5 text-muted-foreground">{t('tracking.directory.description')}</p>
        </div>
        <TrackingViewSwitch current="live" />
        <dl className="grid grid-cols-3 divide-x divide-border rounded-md border border-border bg-card">
          {summary.map(({ label, value, icon: Icon, tone }) => <div key={label} className="flex min-w-0 flex-col gap-0.5 px-2 py-2">
            <dt className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon aria-hidden="true" className={cn('size-3 shrink-0', tone)} />{label}</dt>
            <dd className="pl-4 text-subheading font-semibold tabular-nums text-ink lg:text-heading">{unavailable ? '—' : value}</dd>
          </div>)}
        </dl>
        <Field>
          <FieldLabel htmlFor={searchId} className="sr-only">{t('tracking.list.search')}</FieldLabel>
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input id={searchId} type="search" value={props.search} onChange={(event) => props.onSearch(event.target.value)}
              disabled={unavailable} placeholder={t('tracking.list.searchPlaceholder')} className="pl-9" />
          </div>
        </Field>
        <DeviceStateFilter value={props.state} onValueChange={props.onState} disabled={unavailable} />
      </div>
      <p className="sr-only" aria-live="polite">{unavailable ? '' : t('tracking.list.count', { shown: props.devices.length, total: props.total })}</p>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4 lg:px-4 [@media(max-height:600px)]:flex-none [@media(max-height:600px)]:overflow-visible">
        {props.isPending ? <LoadingSkeleton loadingLabel={t('common.loading')} /> : props.failed ? (
          <Empty className="px-1 py-8"><EmptyHeader>
            <EmptyMedia variant="icon"><TriangleAlert aria-hidden="true" /></EmptyMedia>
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
            <CameraGroupHeading count={props.devices.length} />
            <ul aria-label={t('tracking.list.label')} className="divide-y divide-border">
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
                        'flex w-full items-center gap-2 border-l-[3px] px-2 py-3 text-left transition-colors motion-reduce:transition-none',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                        selected ? 'border-[oklch(var(--brand-navy))] bg-accent dark:shadow-[inset_2px_0_var(--heading-ink)]' : 'border-transparent hover:bg-muted/60',
                      )}
                    >
                      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-link max-[359px]:hidden">
                        <Camera aria-hidden="true" className="size-4" />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="flex items-start justify-between gap-2">
                          <span className="line-clamp-2 min-w-0 break-words text-sm font-semibold leading-5 text-ink" title={name}>{name}</span>
                          <DeviceStateBadge state={device.platformState} className={cn('px-1.5', selected && 'bg-card')} />
                        </span>
                        <span className="truncate text-caption tabular-nums text-muted-foreground" title={code}>{code}</span>
                      </span>
                      <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-link" />
                    </button>
                );
                return (
                  <li key={device.id}>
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
