import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { deviceIdSchema, type DeviceId } from '@/lib/deviceIdentity';
import { formatDayMonthYear, formatTime } from '@/lib/time';
import { GPS_EXPORT_MAX_DEVICES, MY_GPS_EXPORTS_KEY, gpsExportsApi, type GpsExportRequest } from '../gpsExports.api';
import { earliestExportStart, exportWallTime, initialExportRange, validateExportRange } from '../gpsExportRange';
import { historyApi } from '../history.api';
import type { HistoryWindow } from '../historyRange';
import { hasPendingGpsExport, useMyGpsExports } from '../useMyGpsExports';
import { GpsExportList } from './GpsExportList';

export function GpsExportDialog({ open, onOpenChange, initialDeviceId, initialRange }: {
  open: boolean;
  onOpenChange(open: boolean): void;
  initialDeviceId: string | null;
  initialRange: HistoryWindow | null;
}) {
  const { t } = useLanguage();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const parsedId = deviceIdSchema.safeParse(initialDeviceId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} className="gap-5 sm:max-w-2xl sm:p-6"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          titleRef.current?.focus();
        }}>
        <DialogHeader>
          <DialogTitle ref={titleRef} tabIndex={-1} className="outline-none">{t('tracking.export.title')}</DialogTitle>
          <DialogDescription>{t('tracking.export.note')}</DialogDescription>
        </DialogHeader>
        <GpsExportForm initialDeviceIds={parsedId.success ? [parsedId.data] : []} initialRange={initialRange} />
        <GpsExportList />
      </DialogContent>
    </Dialog>
  );
}

function GpsExportForm({ initialDeviceIds, initialRange }: {
  initialDeviceIds: DeviceId[];
  initialRange: HistoryWindow | null;
}) {
  const { t, language } = useLanguage();
  const queryClient = useQueryClient();
  const [selection, setSelection] = useState(initialDeviceIds);
  const [search, setSearch] = useState('');
  const [fields, setFields] = useState(() => initialExportRange(initialRange));
  const devices = useQuery({ queryKey: ['tracking', 'history-devices'], queryFn: historyApi.devices });
  const myExports = useMyGpsExports();
  const exportPending = hasPendingGpsExport(myExports.data?.data);
  const create = useMutation({
    mutationFn: (body: GpsExportRequest) => gpsExportsApi.request(body),
    onSettled: () => queryClient.invalidateQueries({ queryKey: MY_GPS_EXPORTS_KEY }),
  });

  const now = new Date();
  const earliest = earliestExportStart(now);
  const range = validateExportRange(fields, earliest, now);
  const min = exportWallTime(earliest);
  const max = exportWallTime(now);
  const earliestLabel = `${formatDayMonthYear(earliest, language)} ${formatTime(earliest, language)}`;
  const cameras = devices.data ?? [];
  const availableIds = new Set(cameras.map((camera) => camera.id));
  const deviceIds = selection.filter((id) => availableIds.has(id));
  const full = deviceIds.length >= GPS_EXPORT_MAX_DEVICES;
  const term = search.trim().toLowerCase();
  const visibleCameras = cameras.filter(({ deviceCode, name }) =>
    deviceCode.toLowerCase().includes(term) || name?.toLowerCase().includes(term));
  const createError = create.isError ? apiErrorOf(create.error, t) : null;
  const noData = createError?.code === 'GPS_EXPORT_NO_DATA';
  const canCreate = deviceIds.length > 0 && !('error' in range) && !create.isPending && !exportPending;

  const clearCreateError = () => {
    if (create.isError) create.reset();
  };

  return (
    <form noValidate className="flex min-w-0 flex-col gap-5" onSubmit={(event) => {
      event.preventDefault();
      const submittedAt = new Date();
      const currentRange = validateExportRange(fields, earliestExportStart(submittedAt), submittedAt);
      if (canCreate && !('error' in currentRange)) create.mutate({ deviceIds, ...currentRange });
    }}>
      <fieldset className="min-w-0" aria-describedby={noData ? 'gps-export-range-hint gps-export-no-data' : 'gps-export-range-hint'}>
        <legend className="text-control font-semibold">{t('tracking.export.range')}</legend>
        <div className="mt-2 grid min-w-0 gap-3 sm:grid-cols-2">
          {(['start', 'end'] as const).map((edge) => {
            const error = (fields.start || fields.end) && 'error' in range && range.field === edge ? range.error : null;
            const id = edge === 'start' ? 'gps-export-start' : 'gps-export-end';
            return (
              <Field key={edge} className="min-w-0 gap-1.5">
                <FieldLabel htmlFor={id} className="text-caption">
                  {t(edge === 'start' ? 'tracking.export.start' : 'tracking.export.end')}
                </FieldLabel>
                <DateTimePicker id={id} label={t(edge === 'start' ? 'tracking.export.start' : 'tracking.export.end')}
                  min={edge === 'end' && fields.start >= min && fields.start < max ? fields.start : min} max={max}
                  value={fields[edge]} aria-invalid={error ? true : undefined}
                  aria-describedby={error ? `${id}-error` : undefined}
                  onChange={(value) => {
                    clearCreateError();
                    setFields({ ...fields, [edge]: value });
                  }} />
                {error ? (
                  <p id={`${id}-error`} role="alert" className="text-caption text-destructive">
                    {t(`tracking.export.validation.${error}`, { earliest: earliestLabel })}
                  </p>
                ) : null}
              </Field>
            );
          })}
        </div>
        <p id="gps-export-range-hint" className="mt-2 text-caption text-muted-foreground">
          {t('tracking.export.rangeHint', { earliest: earliestLabel })}
        </p>
        {noData ? (
          <p id="gps-export-no-data" role="alert" className="mt-1 text-control text-destructive">
            {t('tracking.export.noData')}
          </p>
        ) : null}
      </fieldset>

      <fieldset className="min-w-0" aria-describedby="gps-export-count">
        <legend className="sr-only">{t('tracking.export.cameras')}</legend>
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <p aria-hidden="true" className="text-control font-semibold">{t('tracking.export.cameras')}</p>
          <span id="gps-export-count" aria-live="polite" className="text-caption tabular-nums text-muted-foreground">
            {t('tracking.export.cameraCount', { count: deviceIds.length, max: GPS_EXPORT_MAX_DEVICES })}
          </span>
        </div>
        <div className="min-w-0 overflow-hidden rounded-lg border border-border">
          <div className="relative border-b border-border bg-muted/30 p-2">
            <Search aria-hidden="true" className="pointer-events-none absolute left-5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label={t('tracking.export.searchCameras')} value={search}
              placeholder={t('tracking.export.searchCameras')} disabled={cameras.length === 0}
              onChange={(event) => setSearch(event.target.value)} className="pl-9" />
          </div>
          {devices.isPending ? (
            <div role="status" aria-label={t('common.loading')} className="space-y-2 p-3">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-2/3" />
            </div>
          ) : devices.isError && !devices.data ? (
            <div className="flex flex-wrap items-center justify-between gap-2 p-3">
              <p role="alert" className="text-control text-destructive">{t('tracking.export.camerasFailed')}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => void devices.refetch()}>{t('common.retry')}</Button>
            </div>
          ) : visibleCameras.length === 0 ? (
            <p role="status" className="p-4 text-control text-muted-foreground">{t('evidence.cameraNone')}</p>
          ) : (
            <ul className="grid max-h-40 grid-cols-1 content-start gap-1 overflow-y-auto overscroll-contain p-1.5 sm:grid-cols-2">
              {visibleCameras.map((camera) => {
                const selected = deviceIds.includes(camera.id);
                return (
                  <li key={camera.id} className="min-w-0">
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-transparent px-2.5 py-1.5 hover:bg-muted has-[:checked]:border-primary/20 has-[:checked]:bg-primary/10 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60">
                      <input type="checkbox" checked={selected} disabled={full && !selected}
                        className="size-4 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                        onChange={(event) => {
                          clearCreateError();
                          const checked = event.target.checked;
                          setSelection(checked ? [...deviceIds, camera.id] : deviceIds.filter((id) => id !== camera.id));
                        }} />
                      <span className="flex min-w-0 flex-col break-words">
                        <span className="text-control font-medium tabular-nums">{camera.deviceCode}</span>
                        {camera.name && camera.name !== camera.deviceCode ? (
                          <span className="text-caption text-muted-foreground">{camera.name}</span>
                        ) : null}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {full ? <p className="mt-1.5 text-caption text-muted-foreground">{t('tracking.export.cameraLimit', { max: GPS_EXPORT_MAX_DEVICES })}</p> : null}
      </fieldset>

      {createError && !noData ? (
        <p role="alert" className="break-words text-control text-destructive">{createError.message}</p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
        {exportPending ? (
          <p id="gps-export-pending-hint" role="status" className="text-caption text-muted-foreground">{t('tracking.export.pendingHint')}</p>
        ) : null}
        <Button type="submit" className="w-full sm:w-auto" disabled={!canCreate} aria-busy={create.isPending}
          aria-describedby={exportPending ? 'gps-export-pending-hint' : undefined}>{t('tracking.export.create')}</Button>
      </div>
    </form>
  );
}
