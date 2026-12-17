import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { skipToken, useQuery } from '@tanstack/react-query';
import { FileSpreadsheet, ListFilter, RotateCcw, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import excelFileIcon from '@/assets/icons/excel-file.svg';
import { LoadingSkeleton } from '@/components/command-center/LoadingSkeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { MapCanvas } from '@/components/map/MapCanvas';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { SearchSelect } from '@/components/ui/search-select';
import { loadCameraWorkOrders, workOrderRangeWithin as workOrderRange } from '@/features/evidence/evidenceWorkOrders';
import type { WorkOrderRow } from '@/features/work-orders/workOrders.api';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { deviceIdSchema } from '@/lib/deviceIdentity';
import { formatTime } from '@/lib/time';
import { usePermission } from '@/lib/usePermission';
import { cn } from '@/lib/utils';
import { CoordinatesCopy } from './components/CoordinatesCopy';
import { GpsExportDialog } from './components/GpsExportDialog';
import { RouteLayers } from './components/RouteLayers';
import { RouteSummary } from './components/RouteSummary';
import { TrackingViewSwitch } from '../tracking/components/TrackingViewSwitch';
import { VIEW_PARAM } from '../tracking/trackingView';
import { historyApi } from './history.api';
import { earliestExportStart, exportWallTime } from './gpsExportRange';
import {
  HISTORY_MAX_DAYS,
  bangkokInstant,
  historyEndLimit,
  historySearch,
  parseHistoryQuery,
  problemField,
  rangeFieldsOf,
  rangeProblem,
  spansYears,
  windowOfFields,
  type HistoryWindow,
  type RangeFields,
  type RangeProblem,
} from './historyRange';
import { dayLabel, timelineDatesOf, timelineView } from './historyTimeline';

const PROBLEM_KEY: Record<RangeProblem, TranslationKey> = {
  incomplete: 'tracking.history.rangeIncomplete',
  endBeforeStart: 'tracking.history.rangeEndBeforeStart',
  tooLong: 'tracking.history.rangeTooLong',
  future: 'tracking.history.rangeFuture',
};
const EMPTY_RANGE: RangeFields = { startDate: '', startTime: '', endDate: '', endTime: '' };

export function HistoryPage({ viewSwitch = false }: { viewSwitch?: boolean } = {}) {
  const { t, language } = useLanguage();
  useDocumentTitle(t('navigation.trackingHistory'));
  const [params, setParams] = useSearchParams();
  const query = useMemo(() => parseHistoryQuery(params), [params]);
  const hasLoadedRange = Date.parse(params.get('from') ?? '') === Date.parse(query.from)
    && Date.parse(params.get('to') ?? '') === Date.parse(query.to);
  const parsedId = deviceIdSchema.safeParse(query.deviceId);
  const deviceId = parsedId.success ? parsedId.data : null;
  const hasCamera = deviceId !== null;
  const now = new Date();
  const earliest = earliestExportStart(now);
  const minimumDateTime = exportWallTime(earliest);
  const maximumDateTime = exportWallTime(now);
  const [focus, setFocus] = useState<[number, number] | null>(null);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const canExport = usePermission('tracking:export');
  const [exportOpen, setExportOpen] = useState(false);
  const [draft, setDraft] = useState<RangeFields>(() => hasLoadedRange ? rangeFieldsOf(query) : EMPTY_RANGE);
  const context = query.deviceId;
  const [seen, setSeen] = useState(context);
  const [workOrderChoice, setWorkOrderChoice] = useState<{ id: string; searchFields: RangeFields; range: HistoryWindow } | null>(null);
  const workOrderId = workOrderChoice?.id ?? '';
  if (seen !== context) {
    setSeen(context);
    setWorkOrderChoice(null);
  }
  useEffect(() => {
    setDraft(hasLoadedRange ? rangeFieldsOf({ from: query.from, to: query.to }) : EMPTY_RANGE);
    setWorkOrderChoice((choice) => choice && hasLoadedRange && choice.range.from === query.from && choice.range.to === query.to ? choice : null);
  }, [query.from, query.to, hasLoadedRange]);

  const draftWindow = windowOfFields(draft);
  const problem = rangeProblem(draftWindow);
  const startDateTime = draft.startDate && draft.startTime ? `${draft.startDate}T${draft.startTime}` : '';
  const endDateTime = draft.endDate && draft.endTime ? `${draft.endDate}T${draft.endTime}` : '';
  const startInRange = startDateTime > minimumDateTime && startDateTime < maximumDateTime;
  const minimumEndDateTime = startInRange ? startDateTime : minimumDateTime;
  const startInstant = startInRange ? bangkokInstant(draft.startDate, draft.startTime) : null;
  const maximumEndDateTime = startInstant ? exportWallTime(historyEndLimit(startInstant, now)) : maximumDateTime;
  const fieldError = problem !== null && (draft.startDate || draft.endDate) ? problemField(problem, draft) : null;
  const edit = (edge: 'start' | 'end') => (value: string) => {
    const [date = '', time = ''] = value.split('T');
    const [wallTime = ''] = time.split('.', 1);
    setWorkOrderChoice(null);
    setDraft((current) => edge === 'start'
      ? { ...current, startDate: date, startTime: wallTime }
      : { ...current, endDate: date, endTime: wallTime });
  };

  const devices = useQuery({ queryKey: ['tracking', 'history-devices'], queryFn: historyApi.devices });
  const device = devices.data?.find((item) => item.id === query.deviceId) ?? null;
  const canReadWorkOrders = usePermission('work-orders:read');
  const cameraWorkOrders = useQuery({
    queryKey: ['evidence', 'work-orders', query.deviceId],
    queryFn: device && canReadWorkOrders ? () => loadCameraWorkOrders(device.id) : skipToken,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const workOrderSearchFields = workOrderChoice?.searchFields ?? draft;
  const searchWindow = windowOfFields(workOrderSearchFields);
  const workOrderWindow = searchWindow && rangeProblem(searchWindow) === null
    ? { from: searchWindow.from, to: new Date(Math.min(Date.parse(searchWindow.to), Date.now())).toISOString() }
    : null;
  const workPeriodOf = (order: WorkOrderRow): HistoryWindow | null => {
    if (!order.workWindow) return null;
    const from = Math.max(Date.parse(order.workWindow.from), earliest.getTime());
    const to = Math.min(order.workWindow.to ? Date.parse(order.workWindow.to) : now.getTime(), now.getTime());
    return to > from ? { from: new Date(from).toISOString(), to: new Date(to).toISOString() } : null;
  };
  const availableWorkOrders = (cameraWorkOrders.data ?? []).flatMap((order) => {
    if (!order.cameras.some((camera) => camera.deviceId === query.deviceId)) return [];
    if (workOrderWindow && !workOrderRange(order, workOrderWindow)) return [];
    const range = workPeriodOf(order);
    if (!range) return [];
    return [{ value: order.id, label: [order.workOrderNo, order.title].filter(Boolean).join(' · '), range }];
  });
  const chooseWorkOrder = (id: string) => {
    const choice = availableWorkOrders.find((item) => item.value === id);
    if (!choice) {
      setDraft(workOrderSearchFields);
      setWorkOrderChoice(null);
      return;
    }
    setWorkOrderChoice({ id, searchFields: workOrderSearchFields, range: choice.range });
    setDraft(rangeFieldsOf(choice.range));
  };
  const history = useQuery({
    queryKey: ['tracking', 'history', query.deviceId, query.from, query.to],
    queryFn: deviceId && hasLoadedRange ? () => historyApi.history(deviceId, query.from, query.to) : skipToken,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

  const go = (next: { deviceId?: string | null; window?: HistoryWindow }) => {
    setFocus(null);
    const window = next.window ?? (hasLoadedRange ? { from: query.from, to: query.to } : null);
    const deviceId = next.deviceId === undefined ? query.deviceId : next.deviceId;
    const search = window ? new URLSearchParams(historySearch({ deviceId, ...window })) : new URLSearchParams();
    if (window) setDraft(rangeFieldsOf(window));
    else if (deviceId) search.set('deviceId', deviceId);
    const view = params.get(VIEW_PARAM);
    if (view) search.set(VIEW_PARAM, view);
    setParams(search);
  };

  const pending =
    problem === null && draftWindow !== null && (!hasLoadedRange || draftWindow.from !== query.from || draftWindow.to !== query.to);
  const show = () => {
    if (pending) return go({ window: draftWindow });
    setFocus(null);
    void history.refetch();
  };
  const canClear = Boolean(query.deviceId || hasLoadedRange || draft.startDate || draft.endDate || workOrderChoice);
  const clear = () => {
    setFocus(null);
    setDraft(EMPTY_RANGE);
    setWorkOrderChoice(null);
    const search = new URLSearchParams(params);
    for (const key of ['deviceId', 'from', 'to']) search.delete(key);
    setParams(search);
  };
  const clockOf = (iso: string) => {
    const second = new Date(iso).getUTCSeconds();
    return `${dayLabel(iso, language, spansYears(query))} ${formatTime(iso, language)}${second ? `:${String(second).padStart(2, '0')}` : ''}`;
  };

  const typedExportRange = draftWindow && problem !== 'endBeforeStart' ? draftWindow : null;
  const exportRange = typedExportRange ?? (hasLoadedRange ? { from: query.from, to: query.to } : null);
  const route = hasLoadedRange ? history.data : undefined;
  const error = history.isError ? apiErrorOf(history.error, t).message : null;
  const stops = route?.timeline.filter((item) => item.kind === 'stop').length ?? 0;
  const timelineDates = timelineDatesOf(query);

  const rangeError = (idPrefix: string, edge: 'start' | 'end') => {
    if (fieldError !== edge || problem === null) return null;
    const suggestExport = problem === 'tooLong' && canExport;
    return (
      <p id={`${idPrefix}-${edge}-error`} role="alert" className="text-caption text-destructive">
        {t(suggestExport ? 'tracking.history.rangeTooLongExport' : PROBLEM_KEY[problem], { days: HISTORY_MAX_DAYS })}
      </p>
    );
  };

  const renderPanel = (idPrefix: string) => (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-card">
      <div className="flex shrink-0 flex-col gap-2 border-b border-border px-4 py-3">
        <div data-slot="history-heading" className="flex flex-col gap-1">
          <p aria-hidden="true" className="text-title font-semibold">{t('navigation.trackingHistory')}</p>
          <p className="text-caption leading-5 text-muted-foreground">{t('tracking.history.description')}</p>
        </div>
        {canExport ? (
          <Button type="button" size="sm" className="self-start gap-1.5 bg-[#217346] px-2.5 text-white shadow-none hover:bg-[#185c37] active:bg-[#134b2c] focus-visible:ring-[#217346] [@media(pointer:fine)]:min-h-8" onClick={() => setExportOpen(true)}>
            <FileSpreadsheet data-icon="inline-start" aria-hidden="true" />{t('tracking.export.button')}
          </Button>
        ) : null}
        {viewSwitch ? <TrackingViewSwitch current="history" /> : null}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
      <div className="flex shrink-0 flex-col gap-2">
        <FieldGroup className="gap-2">
          <Field className="min-w-0 gap-1">
            <FieldLabel htmlFor={`${idPrefix}-camera`}>{t('tracking.history.camera')}</FieldLabel>
            <SearchSelect id={`${idPrefix}-camera`} value={query.deviceId ?? ''}
              onChange={(value) => go({
                deviceId: value || null,
                ...(!problem && draftWindow ? { window: draftWindow } : {}),
              })}
              options={(devices.data ?? []).map((item) => ({ value: item.id,
                label: item.name && item.name !== item.deviceCode ? `${item.deviceCode} · ${item.name}` : item.deviceCode }))}
              placeholder={t('evidence.cameraPlaceholder')} emptyText={t('evidence.cameraNone')}
              clearLabel={t('common.pickerClear')} disabled={devices.isPending}
              className="[@media(pointer:fine)]:[&_input]:h-9 [@media(pointer:fine)]:[&_input]:min-h-9" />
          </Field>
        </FieldGroup>
        <Field className="min-w-0 gap-1">
          <FieldLabel htmlFor={`${idPrefix}-work-order`}>{t('evidence.workOrder.label')}</FieldLabel>
          <SearchSelect id={`${idPrefix}-work-order`} value={workOrderId} onChange={chooseWorkOrder}
            options={availableWorkOrders}
            wrapOptions placeholder={t(!device ? 'evidence.workOrder.pickCamera' : cameraWorkOrders.isPending ? 'evidence.workOrder.loading' : 'evidence.workOrder.searchPlaceholder')}
            emptyText={t('tracking.history.workOrderEmpty')} clearLabel={t('evidence.workOrder.clear')}
            disabled={!device || !canReadWorkOrders || cameraWorkOrders.isPending}
            aria-describedby={canReadWorkOrders ? undefined : `${idPrefix}-work-order-hint`}
            className="[@media(pointer:fine)]:[&_input]:h-9 [@media(pointer:fine)]:[&_input]:min-h-9" />
        </Field>
        {canReadWorkOrders ? null : (
          <p id={`${idPrefix}-work-order-hint`} className="text-caption text-muted-foreground">
            {t('evidence.workOrder.noPermission')}
          </p>
        )}
        {canReadWorkOrders && cameraWorkOrders.isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-caption text-destructive">
            <p>{t('evidence.workOrder.loadFailed')}</p>
            <Button type="button" size="sm" variant="outline" onClick={() => void cameraWorkOrders.refetch()}>
              {t('evidence.workOrder.retry')}
            </Button>
          </div>
        ) : null}
        <div className="flex flex-col gap-2">
          <FieldGroup role="group" aria-label={t('tracking.history.rangeTitle')} className="grid grid-cols-1 gap-2">
            <Field data-disabled={!hasCamera} className="min-w-0 gap-1">
              <FieldLabel htmlFor={`${idPrefix}-from`} className="text-caption">{t('tracking.history.rangeStart')}</FieldLabel>
              <DateTimePicker
                id={`${idPrefix}-from`}
                label={t('tracking.history.rangeStart')}
                disabled={!hasCamera}
                value={startDateTime}
                min={minimumDateTime}
                max={maximumDateTime}
                aria-invalid={fieldError === 'start' ? true : undefined}
                aria-describedby={fieldError === 'start' ? `${idPrefix}-start-error` : undefined}
                onChange={edit('start')}
              />
              {rangeError(idPrefix, 'start')}
            </Field>
            <Field data-disabled={!hasCamera} className="min-w-0 gap-1">
              <FieldLabel htmlFor={`${idPrefix}-to`} className="text-caption">{t('tracking.history.rangeEnd')}</FieldLabel>
              <DateTimePicker
                id={`${idPrefix}-to`}
                label={t('tracking.history.rangeEnd')}
                disabled={!hasCamera}
                value={endDateTime}
                min={minimumEndDateTime}
                max={maximumEndDateTime}
                aria-invalid={fieldError === 'end' ? true : undefined}
                aria-describedby={fieldError === 'end' ? `${idPrefix}-end-error` : undefined}
                onChange={edit('end')}
              />
              {rangeError(idPrefix, 'end')}
            </Field>
          </FieldGroup>
          {canExport ? (
            <Button type="button" variant="secondary" className="w-full min-h-11 gap-2.5 border-0 text-foreground shadow-none hover:bg-muted/80 active:bg-muted/65 [@media(pointer:fine)]:min-h-9 [@media(pointer:fine)]:py-1"
              disabled={!typedExportRange} onClick={() => setExportOpen(true)}>
              <img src={excelFileIcon} alt="" aria-hidden="true" width={20} height={20} className="size-5 shrink-0" />{t('tracking.history.exportThisRange')}
            </Button>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" className="min-h-11 [@media(pointer:fine)]:min-h-9 [@media(pointer:fine)]:py-1" disabled={!hasCamera || problem !== null} onClick={show}>
              {t('tracking.history.show')}
            </Button>
            <Button type="button" variant="outline" className="min-h-11 [@media(pointer:fine)]:min-h-9 [@media(pointer:fine)]:py-1" disabled={!canClear} onClick={clear}>
              <RotateCcw data-icon="inline-start" aria-hidden="true" />{t('tracking.history.clear')}
            </Button>
          </div>
        </div>
        {pending ? <p className="text-sm font-medium text-warning-foreground">{t('tracking.history.notLoaded')}</p> : null}
        {query.deviceId && hasLoadedRange ? (
          <p className={pending ? 'text-caption text-muted-foreground' : 'sr-only'}>
            {t('tracking.history.loadedRange', { from: clockOf(query.from), to: clockOf(query.to) })}
          </p>
        ) : null}
      </div>

      {error ? (
        <Alert variant="destructive" className="shrink-0">
          <TriangleAlert aria-hidden="true" />
          <div>
            <AlertTitle>{t('tracking.history.loadFailed')}</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </div>
        </Alert>
      ) : null}
      {route?.truncated ? (
        <Alert className="shrink-0">
          <TriangleAlert aria-hidden="true" />
          <div>
            <AlertTitle>{t('tracking.history.truncatedTitle')}</AlertTitle>
            <AlertDescription>{t('tracking.history.truncatedBody')}</AlertDescription>
          </div>
        </Alert>
      ) : null}

        <div className="flex shrink-0 flex-col gap-3 border-t border-border pt-3" aria-busy={history.isFetching}>
          {devices.isPending ? <LoadingSkeleton loadingLabel={t('common.loading')} className="p-0" /> : !query.deviceId ? (
            <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
              {t('tracking.history.pickCamera')}
            </p>
          ) : !hasLoadedRange ? (
            <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
              {t('tracking.history.pickRange')}
            </p>
          ) : history.isFetching && !route ? (
            <LoadingSkeleton loadingLabel={t('common.loading')} />
          ) : route && route.pointCount === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
              {t('tracking.history.empty')}
            </p>
          ) : route ? (
            <>
              <RouteSummary route={route} stops={stops}
                onFocus={(point) => { setFocus(point); setMobilePanelOpen(false); }} />
              <h2 id={`${idPrefix}-timeline`} className="shrink-0 text-sm font-semibold">{t('tracking.history.timeline')}</h2>
              <ol aria-labelledby={`${idPrefix}-timeline`} className="flex flex-col gap-1">
                {route.timeline.map((item) => {
                  const view = timelineView(item, language, timelineDates);
                  return (
                    <li key={view.key} className="rounded-lg hover:bg-muted">
                      <button
                        type="button"
                        onClick={() => { setFocus(view.focus); setMobilePanelOpen(false); }}
                        className={cn('w-full rounded-lg px-3 pt-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', view.point ? 'pb-1' : 'pb-2')}
                      >
                        <span className={view.kind === 'gap' ? 'text-muted-foreground' : undefined}>
                          {t(view.labelKey, view.params)}
                        </span>
                        {view.distance ? (
                          <span className="block text-xs text-muted-foreground">{t(view.distance.key, view.distance.params)}</span>
                        ) : null}
                        {view.noSignal ? (
                          <span className="block text-xs text-muted-foreground">{t(view.noSignal.key, view.noSignal.params)}</span>
                        ) : null}
                      </button>
                      {view.point ? (
                        <CoordinatesCopy lat={view.point.lat} lng={view.point.lng} label={t(view.point.key, view.point.params)}
                          className="px-3 pb-2 text-muted-foreground" />
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );

  return (
    <Dialog open={mobilePanelOpen} onOpenChange={setMobilePanelOpen}>
      <section aria-labelledby="tracking-history-title" aria-busy={devices.isPending || history.isFetching} className="relative isolate flex min-h-0 min-w-0 flex-1 overflow-hidden bg-muted">
        <h1 id="tracking-history-title" className="sr-only">{t('navigation.trackingHistory')}</h1>
        <aside aria-label={t('tracking.history.openPanel')} className="hidden min-h-0 w-80 shrink-0 flex-col overflow-hidden border-r border-border bg-card lg:flex">
          {renderPanel('history')}
        </aside>
        <div className="relative isolate min-h-0 min-w-0 flex-1 overflow-hidden">
          {devices.isPending ? <Skeleton aria-hidden="true" className="absolute inset-0 z-[400] rounded-none" /> : null}
          <div className="absolute inset-0 z-0">
            <MapCanvas zoomControlPosition="topright" className="tracking-live-map">
              {route && route.pointCount > 0 ? <RouteLayers route={route} focus={focus} /> : null}
            </MapCanvas>
          </div>
          <div className="absolute left-3 top-3 z-[500] lg:hidden">
            <DialogTrigger asChild>
              <Button type="button" variant="outline" className="bg-card shadow-sm"><ListFilter aria-hidden="true" />{t('tracking.history.openPanel')}</Button>
            </DialogTrigger>
          </div>
        </div>
      </section>
      <DialogContent closeLabel={t('tracking.history.closePanel')} className={cn(
        'flex h-dvh max-h-dvh flex-col gap-0 overflow-hidden p-0 lg:hidden [&_[data-slot=history-heading]]:min-h-10 [&_[data-slot=history-heading]]:pr-12',
        exportOpen && 'invisible',
      )}>
        <DialogHeader className="sr-only">
          <DialogTitle>{t('navigation.trackingHistory')}</DialogTitle>
          <DialogDescription className="sr-only">{t('tracking.history.description')}</DialogDescription>
        </DialogHeader>
        {renderPanel('history-mobile')}
      </DialogContent>
      {canExport ? (
        <GpsExportDialog open={exportOpen} onOpenChange={setExportOpen} initialDeviceId={query.deviceId}
          initialRange={exportRange} />
      ) : null}
    </Dialog>
  );
}
