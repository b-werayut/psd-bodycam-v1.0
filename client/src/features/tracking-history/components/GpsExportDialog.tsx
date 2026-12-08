import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { parseISO } from 'date-fns';
import { X } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { DateRangePicker, dateRangeFromStrings, dateRangeToStrings } from '@/components/ui/calendar-range-select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { SearchSelect } from '@/components/ui/search-select';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { deviceIdSchema, type DeviceId } from '@/lib/deviceIdentity';
import { GPS_EXPORT_MAX_DEVICES, MY_GPS_EXPORTS_KEY, gpsExportsApi, type GpsExportRequest } from '../gpsExports.api';
import { bangkokToday, earliestExportDay, initialExportRange } from '../gpsExportRange';
import { historyApi } from '../history.api';
import { hasPendingGpsExport, useMyGpsExports } from '../useMyGpsExports';
import { GpsExportList } from './GpsExportList';

type ExportDays = { fromDate: string; toDate: string };

const PICKER_ID = 'gps-export-camera';
const CREATE_ID = 'gps-export-create';
const PENDING_HINT_ID = 'gps-export-pending-hint';
const removeButtonId = (id: string) => `gps-export-remove-${id}`;

const keepDialogWhileListOpen = (event: KeyboardEvent) => {
  const target = event.target;
  if (target instanceof HTMLElement && target.getAttribute('role') === 'combobox' && target.getAttribute('aria-expanded') === 'true') {
    event.preventDefault();
  }
};

export function GpsExportDialog({ open, onOpenChange, initialDeviceId, initialFromDate, initialToDate }: {
  open: boolean;
  onOpenChange(open: boolean): void;
  initialDeviceId: string | null;
  initialFromDate: string | null;
  initialToDate: string | null;
}) {
  const { t } = useLanguage();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const parsedId = deviceIdSchema.safeParse(initialDeviceId);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} className="sm:max-w-xl" onEscapeKeyDown={keepDialogWhileListOpen}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          titleRef.current?.focus();
        }}>
        <DialogHeader>
          <DialogTitle ref={titleRef} tabIndex={-1} className="outline-none">{t('tracking.export.title')}</DialogTitle>
        </DialogHeader>
        <GpsExportForm
          initialDeviceIds={parsedId.success ? [parsedId.data] : []}
          initialDays={initialExportRange(initialFromDate, initialToDate)}
        />
        <GpsExportList />
      </DialogContent>
    </Dialog>
  );
}

function GpsExportForm({ initialDeviceIds, initialDays }: { initialDeviceIds: DeviceId[]; initialDays: ExportDays }) {
  const { t, language } = useLanguage();
  const queryClient = useQueryClient();
  const [deviceIds, setDeviceIds] = useState(initialDeviceIds);
  const [range, setRange] = useState(() => dateRangeFromStrings(initialDays.fromDate, initialDays.toDate));
  const devices = useQuery({ queryKey: ['tracking', 'history-devices'], queryFn: historyApi.devices });
  const myExports = useMyGpsExports();
  const exportPending = hasPendingGpsExport(myExports.data?.data);
  const create = useMutation({
    mutationFn: (body: GpsExportRequest) => gpsExportsApi.request(body),
    onSettled: () => queryClient.invalidateQueries({ queryKey: MY_GPS_EXPORTS_KEY }),
  });
  const focusAfterChange = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (focusAfterChange.current) document.getElementById(focusAfterChange.current)?.focus();
    focusAfterChange.current = null;
  }, [deviceIds]);

  const now = new Date();
  const cameras = devices.data ?? [];
  const codeOf = new Map(cameras.map((item) => [item.id, item.deviceCode]));
  const full = deviceIds.length >= GPS_EXPORT_MAX_DEVICES;
  const days = dateRangeToStrings(range);
  const rangeComplete = days.dateFrom !== '' && days.dateTo !== '';
  const blocked = create.isPending || exportPending;
  const canCreate = deviceIds.length > 0 && rangeComplete && !blocked;
  const clearCreateError = () => {
    if (create.isError) create.reset();
  };
  const add = (id: string) => {
    const matchingIds = cameras.filter((camera) => camera.id === id).map((camera) => camera.id);
    const added = matchingIds.find((match) => !deviceIds.includes(match));
    if (added && deviceIds.length === GPS_EXPORT_MAX_DEVICES - 1) {
      focusAfterChange.current = rangeComplete && !blocked ? CREATE_ID : removeButtonId(added);
    }
    clearCreateError();
    setDeviceIds((current) => [...new Set([...current, ...matchingIds])].slice(0, GPS_EXPORT_MAX_DEVICES));
  };
  const remove = (id: DeviceId) => {
    const index = deviceIds.indexOf(id);
    const rest = deviceIds.filter((item) => item !== id);
    const neighbour = rest[index] ?? rest[index - 1];
    focusAfterChange.current = neighbour ? removeButtonId(neighbour) : PICKER_ID;
    clearCreateError();
    setDeviceIds((current) => current.filter((item) => item !== id));
  };

  return (
    <form noValidate className="flex min-w-0 flex-col gap-4" onSubmit={(event) => {
      event.preventDefault();
      if (canCreate) create.mutate({ deviceIds, fromDate: days.dateFrom, toDate: days.dateTo });
    }}>
      <Field className="min-w-0">
        <div className="flex items-baseline justify-between gap-3">
          <FieldLabel htmlFor={PICKER_ID}>{t('tracking.export.cameras')}</FieldLabel>
          <span aria-live="polite" className="text-caption tabular-nums text-muted-foreground">
            {t('tracking.export.cameraCount', { count: deviceIds.length, max: GPS_EXPORT_MAX_DEVICES })}
          </span>
        </div>
        <SearchSelect id={PICKER_ID} value="" onChange={add}
          options={cameras.filter((item) => !deviceIds.includes(item.id)).map((item) => ({ value: item.id,
            label: item.name && item.name !== item.deviceCode ? `${item.deviceCode} · ${item.name}` : item.deviceCode }))}
          placeholder={t('evidence.cameraPlaceholder')} emptyText={t('evidence.cameraNone')}
          clearLabel={t('common.pickerClear')} disabled={devices.isPending || full}
          aria-describedby={full ? 'gps-export-camera-limit' : undefined} />
        {full ? (
          <FieldDescription id="gps-export-camera-limit" className="text-caption">
            {t('tracking.export.cameraLimit', { max: GPS_EXPORT_MAX_DEVICES })}
          </FieldDescription>
        ) : null}
        {deviceIds.length > 0 ? (
          <ul aria-label={t('tracking.export.selectedCameras')} className="flex flex-wrap gap-2">
            {deviceIds.map((id) => {
              const code = codeOf.get(id) ?? id;
              return (
                <li key={id} className="inline-flex max-w-full items-center rounded-full border border-border bg-muted pl-3 text-control">
                  <span className="truncate tabular-nums">{code}</span>
                  <button type="button" id={removeButtonId(id)} aria-label={t('tracking.export.removeCamera', { code })}
                    onClick={() => remove(id)}
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [@media(pointer:fine)]:size-8">
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </Field>
      <Field className="min-w-0">
        <FieldLabel asChild><p>{t('tracking.export.range')}</p></FieldLabel>
        <DateRangePicker value={range} onChange={(next) => { clearCreateError(); setRange(next); }} language={language}
          ariaLabel={t('tracking.export.range')} placeholder={t('common.dateRange.placeholder')}
          selectEndLabel={t('common.dateRange.selectEnd')} clearLabel={t('common.dateRange.clear')}
          minDate={parseISO(earliestExportDay(now))} maxDate={parseISO(bangkokToday(now))} className="sm:w-full" />
        <FieldDescription className="text-caption">{t('tracking.export.rangeHint')}</FieldDescription>
      </Field>
      <DialogDescription className="text-caption">{t('tracking.export.note')}</DialogDescription>
      {create.isError ? (
        <p role="alert" className="break-words text-caption text-destructive">{apiErrorOf(create.error, t).message}</p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
        <p id={PENDING_HINT_ID} aria-live="polite" className="text-caption text-muted-foreground">
          {exportPending ? t('tracking.export.pendingHint') : null}
        </p>
        <Button type="submit" id={CREATE_ID} disabled={!canCreate}
          aria-describedby={exportPending ? PENDING_HINT_ID : undefined}>{t('tracking.export.create')}</Button>
      </div>
    </form>
  );
}
