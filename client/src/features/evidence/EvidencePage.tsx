import { skipToken, useQuery } from '@tanstack/react-query';
import { Camera, Download, PanelLeftClose, PanelLeftOpen, Play, TriangleAlert, Video, VideoOff, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { Can } from '@/components/Can';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { SearchSelect } from '@/components/ui/search-select';
import { bangkokDateOf, dayWindowOf } from '@/features/tracking-history/historyRange';
import { LoadingSkeleton } from '@/components/command-center/LoadingSkeleton';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { usePermission } from '@/lib/usePermission';
import { StreamPlayer } from '../streaming/components/StreamPlayer';
import { streamingApi, type RecordingFile } from '../streaming/streaming.api';
import { EvidenceExportDialog } from './components/EvidenceExportDialog';
import { EvidenceDownloadStatus } from './components/EvidenceDownloadStatus';
import { RecordingDatePicker } from './components/RecordingDatePicker';
import { RecordingFileList } from './components/RecordingFileList';
import { RecordingSegmentsPanel, type SegmentsState } from './components/RecordingSegmentsPanel';
import {
  PLAYBACK_MAX_RANGE_HOURS,
  playableRecordingSegments,
  recordingDateRange,
  recordingDatesFromParams,
  type RecordingDateRange,
  type EvidenceRange,
} from './evidenceRange';
import { recordingClock } from './recordingPresentation';
import { loadCameraWorkOrders, segmentWorkOrders, workOrderRangeWithin } from './evidenceWorkOrders';
import { evidenceExportsApi } from './evidenceExports.api';
import { downloadFileName } from './evidenceDownload';
import { useEvidenceDownload } from './useEvidenceDownload';
import './evidence.css';

type SegmentChoice =
  | { kind: 'segment'; sourceKey: string }
  | { kind: 'work-order'; workOrderId: string };

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export function EvidencePage() {
  const { t, language } = useLanguage();
  useDocumentTitle(t('evidence.title'));
  const [params, setParams] = useSearchParams();
  const [collapsed, setCollapsed] = useState(false);
  const panelLabel = t(collapsed ? 'evidence.expand' : 'evidence.collapse');
  const mediaRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<HTMLDivElement>(null);
  const previousPlayer = useRef<DOMRect | undefined>(undefined);
  const togglePanel = () => {
    if (window.matchMedia('(max-width: 1023px) and (prefers-reduced-motion: no-preference)').matches) {
      previousPlayer.current = playerRef.current?.getBoundingClientRect();
    }
    setCollapsed((value) => !value);
  };

  useLayoutEffect(() => {
    const media = mediaRef.current;
    const player = playerRef.current;
    const before = previousPlayer.current;
    previousPlayer.current = undefined;
    if (!media || !player || !before) return;
    const after = player.getBoundingClientRect();
    const timing = { duration: 280, easing: 'cubic-bezier(0.22, 0.8, 0.25, 1)' };
    const slide = media.animate?.(
      [{ transform: `translateY(${before.top - after.top}px)` }, { transform: 'translateY(0)' }],
      timing,
    );
    const resize = player.animate?.(
      [before, after].map(({ height }) => ({ flexBasis: `${height}px`, flexGrow: 0 })),
      timing,
    );
    return () => {
      slide?.cancel();
      resize?.cancel();
    };
  }, [collapsed]);

  const now = useNow();
  const today = bangkokDateOf(now);
  const dates = recordingDatesFromParams(params, now);
  const deviceId = params.get('deviceId')?.trim() ?? '';
  // Work-order selection changes playback bounds, not the loaded recording list.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const searchRange = useMemo(() => dates ? recordingDateRange(dates, now) : null, [deviceId, dates?.fromDay, dates?.toDay, today]);
  const cameraDateContext = `${deviceId}|${dates?.fromDay ?? ''}|${dates?.toDay ?? ''}|${today}`;

  const devices = useQuery({ queryKey: ['evidence', 'devices'], queryFn: streamingApi.devices });
  const device = devices.data?.find((d) => d.id === deviceId) ?? null;

  const canReadWorkOrders = usePermission('work-orders:read');
  const cameraWorkOrders = useQuery({
    queryKey: ['evidence', 'work-orders', deviceId],
    queryFn: () => loadCameraWorkOrders(deviceId),
    enabled: device !== null && searchRange !== null && canReadWorkOrders,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const availableWorkOrders = canReadWorkOrders && searchRange && cameraWorkOrders.data !== undefined
    ? cameraWorkOrders.data.filter((order) =>
      order.cameras.some((camera) => camera.deviceId === deviceId) && workOrderRangeWithin(order, searchRange) !== null)
    : null;
  const context = `${cameraDateContext}|${searchRange?.from ?? ''}|${searchRange?.to ?? ''}`;
  const [seen, setSeen] = useState(context);
  const [segmentChoice, setSegmentChoice] = useState<SegmentChoice | null>(null);
  const [playingSegment, setPlayingSegment] = useState<RecordingFile | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportRange, setExportRange] = useState<EvidenceRange | null>(null);
  const exportButtonRef = useRef<HTMLButtonElement>(null);
  const actionFooterRef = useRef<HTMLElement>(null);
  if (seen !== context) {
    setSeen(context);
    setSegmentChoice(null);
    setPlayingSegment(null);
    setExportOpen(false);
    setExportRange(null);
  }
  const selectedWorkOrder = segmentChoice?.kind === 'work-order'
    ? availableWorkOrders?.find((order) => order.id === segmentChoice.workOrderId) ?? null : null;
  const workOrderRange = selectedWorkOrder && searchRange ? workOrderRangeWithin(selectedWorkOrder, searchRange) : null;

  const recordings = useQuery({
    queryKey: ['evidence', 'recordings', deviceId, searchRange?.from, searchRange?.to],
    queryFn: device && searchRange ? () => streamingApi.recordings({ deviceId: device.id, ...searchRange }) : skipToken,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
  const go = (next: { deviceId?: string; dates?: RecordingDateRange }) => {
    const search = new URLSearchParams();
    const id = next.deviceId ?? deviceId;
    if (id) search.set('deviceId', id);
    const range = next.dates ?? dates;
    if (range) {
      search.set('fromDate', range.fromDay);
      search.set('toDate', range.toDay);
    }
    setParams(search);
  };

  const segments: SegmentsState = !device || !searchRange
    ? { kind: 'idle' }
    : recordings.isFetching
      ? { kind: 'loading' }
      : recordings.isError
        ? { kind: 'error', message: apiErrorOf(recordings.error, t).message }
        : recordings.data
          ? { kind: 'ready', files: playableRecordingSegments(recordings.data.data, searchRange) }
          : { kind: 'idle' };
  const sourceSegment = segments.kind === 'ready' && segmentChoice?.kind === 'segment'
    ? segments.files.find((file) => `${file.startAt}|${file.endAt}` === segmentChoice.sourceKey) ?? null : null;
  const workOrderFiles = segments.kind === 'ready' && workOrderRange
    ? playableRecordingSegments(segments.files, { from: workOrderRange.startAt, to: workOrderRange.endAt }) : [];
  const recordedWorkPeriod = workOrderFiles.reduce<{ from: number; to: number } | null>((bounds, file) => ({
    from: Math.min(bounds?.from ?? Infinity, Date.parse(file.startAt)),
    to: Math.max(bounds?.to ?? -Infinity, Date.parse(file.endAt)),
  }), null);
  const selection: RecordingFile | null = selectedWorkOrder && recordedWorkPeriod ? {
    startAt: new Date(recordedWorkPeriod.from).toISOString(), endAt: new Date(recordedWorkPeriod.to).toISOString(),
    durationSeconds: (recordedWorkPeriod.to - recordedWorkPeriod.from) / 1000,
    workOrder: { id: selectedWorkOrder.id, workOrderNo: selectedWorkOrder.workOrderNo },
  } : sourceSegment;
  const activeKey = sourceSegment ? `${sourceSegment.startAt}|${sourceSegment.endAt}` : null;
  const selectionKey = selection ? `${selection.startAt}|${selection.endAt}|${selectedWorkOrder?.id ?? 'full'}` : null;
  const selectFile = (file: RecordingFile) => setSegmentChoice({ kind: 'segment', sourceKey: `${file.startAt}|${file.endAt}` });
  const playbackTooLong = !!selection && selection.durationSeconds > PLAYBACK_MAX_RANGE_HOURS * 3600;
  const alreadyOpened = !!selection && playingSegment?.startAt === selection.startAt && playingSegment.endAt === selection.endAt;
  const playable = selection && !alreadyOpened && !playbackTooLong ? selection : null;

  useEffect(() => {
    if (playingSegment && window.matchMedia('(max-width: 1023px)').matches) {
      mediaRef.current?.scrollIntoView?.({ block: 'start' });
    }
  }, [playingSegment]);

  const canExport = usePermission('evidence:export');
  const exportPolicy = useQuery({
    queryKey: ['evidence', 'export-policy'],
    queryFn: evidenceExportsApi.policy,
    enabled: canExport,
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const downloadRange = exportRange ? { startAt: exportRange.from, endAt: exportRange.to } : null;
  const downloadWorkOrders = selectedWorkOrder ? [selectedWorkOrder]
    : downloadRange && availableWorkOrders ? segmentWorkOrders(downloadRange, availableWorkOrders) : [];
  const downloadName = downloadRange ? downloadFileName({
    workOrderNos: downloadWorkOrders.map((order) => order.workOrderNo),
    startAt: downloadRange.startAt,
  }) : '';
  const download = useEvidenceDownload(downloadName);
  const resetDownload = download.reset;
  useEffect(() => {
    resetDownload();
    setExportOpen(false);
    setExportRange(null);
  }, [context, selectionKey, resetDownload]);
  const requestExport = (deviceCode: string, range: EvidenceRange) => {
    setExportRange(range);
    setExportOpen(false);
    download.request({ deviceCode, startAt: range.from, endAt: range.to });
  };
  const exportBlocked = !selection || download.requesting;

  const retryRecordings = () => { void recordings.refetch(); };

  const cameraOptions = (devices.data ?? []).map((d) => ({
    value: d.id,
    label: d.name && d.name !== d.deviceCode ? `${d.deviceCode} · ${d.name}` : d.deviceCode,
  }));

  const noRecordings = segments.kind === 'ready' && segments.files.length === 0;

  const cameraName = device?.name?.trim() || device?.deviceCode;

  return (
    <div className="evidence-page" data-collapsed={collapsed}>
      <div className="evidence-workspace">
        <div id="evidence-inspector" className="evidence-inspector" aria-hidden={collapsed}>
          <div className="evidence-search bg-background">
            <header className="flex flex-col gap-1 border-b border-border px-4 py-3 lg:py-4">
              <h1 className="text-subheading font-semibold text-ink lg:text-heading">{t('evidence.title')}</h1>
              <p className="text-caption leading-5 text-muted-foreground">{t('evidence.description')}</p>
            </header>
            <div className="px-4 py-3">
              <FieldGroup className="gap-2">
                <div className="evidence-search-camera-date grid min-w-0 grid-cols-1 gap-2">
                  <Field className="min-w-0 gap-1">
                    <FieldLabel htmlFor="evidence-camera">{t('evidence.camera')}</FieldLabel>
                    <SearchSelect id="evidence-camera" value={device?.id ?? ''} onChange={(value) => go({ deviceId: value })}
                      options={cameraOptions} placeholder={t('evidence.cameraPlaceholder')} emptyText={t('evidence.cameraNone')}
                      clearLabel={t('common.pickerClear')} disabled={devices.isPending} />
                  </Field>
                  <Field className="min-w-0 gap-1">
                    <FieldLabel htmlFor="evidence-day">{t('evidence.day')}</FieldLabel>
                    <RecordingDatePicker key={device?.id ?? ''} value={dates} now={now} disabled={!device}
                      onChange={(dates) => go({ dates })} />
                  </Field>
                </div>
                <Field className="min-w-0 gap-1">
                  <FieldLabel htmlFor="evidence-work-order">{t('evidence.workOrder.label')}</FieldLabel>
                  <SearchSelect id="evidence-work-order" value={selectedWorkOrder?.id ?? ''}
                    onChange={(id) => setSegmentChoice(id ? { kind: 'work-order', workOrderId: id } : null)}
                    options={(availableWorkOrders ?? []).map((order) => ({ value: order.id, label: [order.workOrderNo, order.title].filter(Boolean).join(' · ') }))}
                    wrapOptions placeholder={t(!device ? 'evidence.workOrder.pickCamera' : !canReadWorkOrders ? 'evidence.workOrder.noPermission' : !searchRange ? 'evidence.workOrder.pickDate' : cameraWorkOrders.isPending ? 'evidence.workOrder.loading' : 'evidence.workOrder.searchPlaceholder')}
                    emptyText={t('evidence.workOrder.noMatches')} clearLabel={t('evidence.workOrder.clearFilter')}
                    disabled={!device || !searchRange || !canReadWorkOrders || cameraWorkOrders.isPending} />
                </Field>
              </FieldGroup>
              {selectedWorkOrder && segments.kind === 'ready' && !selection ? <p role="status" className="mt-2 text-caption text-muted-foreground">{t('evidence.segments.emptyWorkOrder')}</p> : null}
              {device && searchRange && canReadWorkOrders && cameraWorkOrders.isPending ? (
                <p role="status" className="mt-2 text-caption text-muted-foreground">{t('evidence.workOrder.loadingPeriods')}</p>
              ) : null}
              {canReadWorkOrders && cameraWorkOrders.isError ? (
                <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-caption text-destructive">
                  <p>{t('evidence.workOrder.loadFailed')}</p>
                  <Button type="button" size="sm" variant="outline" onClick={() => void cameraWorkOrders.refetch()}>
                    {t('evidence.workOrder.retry')}
                  </Button>
                </div>
              ) : null}
              {devices.isError ? (
                <Alert variant="destructive" feedbackScope="operational" className="mt-3">
                  <TriangleAlert aria-hidden="true" />
                  <AlertDescription>
                    {apiErrorOf(devices.error, t).message}
                    <Button type="button" variant="outline" size="sm" onClick={() => void devices.refetch()}>
                      {t('evidence.error.retry')}
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : null}
            </div>
          </div>
          <RecordingFileList state={segments} needsDate={!!device && !searchRange} activeKey={activeKey} workOrders={availableWorkOrders}
            selectedWorkOrderId={selectedWorkOrder?.id ?? null} onSelect={selectFile}
            onSelectWorkOrder={(workOrderId) => setSegmentChoice({ kind: 'work-order', workOrderId })} onRetry={retryRecordings} />
        </div>
        <div ref={mediaRef} className="evidence-media flex min-h-0 min-w-0 flex-col bg-background">
          <header className="flex min-w-0 shrink-0 items-center gap-2 border-b border-border bg-card px-3 py-2">
            {collapsed ? <h1 className="sr-only">{t('evidence.title')}</h1> : null}
            <Button type="button" variant="ghost" size="icon" title={panelLabel} aria-label={panelLabel}
              aria-controls="evidence-inspector" aria-expanded={!collapsed} className="shrink-0 text-ink" onClick={togglePanel}>
              {collapsed ? <PanelLeftOpen aria-hidden="true" className="size-5" /> : <PanelLeftClose aria-hidden="true" className="size-5" />}
            </Button>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">
              <div className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold text-ink">
                {device ? <Camera aria-hidden="true" className="size-4 shrink-0 text-link" /> : null}
                <span className="truncate" title={cameraName}>{cameraName || t('evidence.player.stage')}</span>
                {device && cameraName !== device.deviceCode ? <span className="max-w-[45%] truncate text-caption font-normal tabular-nums text-muted-foreground">{device.deviceCode}</span> : null}
              </div>
              {playingSegment ? (
                <p className="text-caption tabular-nums text-muted-foreground max-xl:w-full">
                  {t('evidence.playing')} · {recordingClock(playingSegment, language, { includeDate: true })}
                </p>
              ) : null}
            </div>
          </header>
          <div ref={playerRef} className="evidence-player">
            {devices.isPending ? (
              <LoadingSkeleton variant="media" loadingLabel={t('common.loading')} className="h-full" />
            ) : device && playingSegment ? (
              <StreamPlayer key={`${device.deviceCode}|${playingSegment.startAt}|${playingSegment.endAt}`}
                device={{ deviceCode: device.deviceCode, deviceName: device.name }}
                playback={{ startAt: playingSegment.startAt, endAt: playingSegment.endAt }} fill hideIdleHint hideAuditNotice errorFeedback="toast"
                metadataAction={<Button type="button" variant="outline" size="sm" className="ml-auto shrink-0"
                  onClick={() => {
                    setPlayingSegment(null);
                    actionFooterRef.current?.focus({ preventScroll: true });
                  }}>
                  <X data-icon="inline-start" aria-hidden="true" />{t('evidence.player.close')}
                </Button>} />
            ) : (
              <Empty role="status" aria-label={t('evidence.player.stage')} className="stream-stage h-full w-full gap-0 rounded-none border-0 p-4 md:p-6">
                <EmptyHeader className="max-w-lg">
                  <EmptyMedia>
                    {selection ? <Play aria-hidden="true" className="size-8 text-sky-200" /> : noRecordings ? (
                      <VideoOff aria-hidden="true" size={36} strokeWidth={1.5} className="stream-stage__icon" />
                    ) : <Video aria-hidden="true" size={36} strokeWidth={1.5} className="stream-stage__icon" />}
                  </EmptyMedia>
                  <EmptyTitle className="stream-stage__title text-control font-medium">
                    {t(selection ? 'evidence.player.readyTitle' : 'evidence.player.empty')}
                  </EmptyTitle>
                  <EmptyDescription className="stream-stage__hint text-caption">
                    {t(!device || !searchRange ? 'evidence.player.chooseCamera' : noRecordings ? 'evidence.player.emptyHint' : selection ? selectedWorkOrder ? 'evidence.player.workOrderSelectionReady' : 'evidence.player.selectionReady' : 'evidence.player.chooseFile')}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </div>
          <RecordingSegmentsPanel state={segments} range={searchRange ?? dayWindowOf(today)}
            idleHint={device ? t('evidence.pickDay') : t('evidence.pickCamera')}
            activeKey={activeKey} selectedRange={selection} onSelect={selectFile} />
        </div>
      </div>
      <aside aria-label={t('evidence.controls.title')} ref={actionFooterRef} tabIndex={-1} className="evidence-action-footer shrink-0 border-t border-border bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {playbackTooLong ? <p role="status" className="mb-2 text-caption text-destructive">{t('evidence.workOrder.playbackTooLong')}</p> : null}
        <div className="evidence-action-buttons grid gap-2">
          <Button type="button" className={canExport ? 'w-full px-2' : 'col-span-full w-full px-2'}
            onClick={playable ? () => setPlayingSegment(playable) : undefined} disabled={!playable}>
            <Play data-icon="inline-start" aria-hidden="true" />{t('evidence.play')}
          </Button>
          <Can permission="evidence:export">
            <Button ref={exportButtonRef} type="button" variant="outline" className="w-full px-2" onClick={() => setExportOpen(true)} disabled={exportBlocked}>
              <Download data-icon="inline-start" aria-hidden="true" />{t('evidence.download.button')}
            </Button>
          </Can>
        </div>
        <Can permission="evidence:export">
          {exportRange ? <p className="mt-2 text-caption tabular-nums text-muted-foreground">{t('evidence.download.chosenRange', { range: recordingClock({ startAt: exportRange.from, endAt: exportRange.to }, language, { includeDate: dates?.fromDay !== dates?.toDay }) })}</p> : null}
          <EvidenceDownloadStatus download={download} name={downloadName} blocked={exportBlocked} onRequest={() => setExportOpen(true)} />
          {exportOpen && selection && device ? (
            <EvidenceExportDialog segment={selection} initialRange={exportRange}
              policy={exportPolicy.data ? { kind: 'ready', maxMinutes: exportPolicy.data.maxMinutes } : exportPolicy.isError ? { kind: 'error' } : { kind: 'loading' }}
              onClose={() => setExportOpen(false)} onConfirm={(range) => requestExport(device.deviceCode, range)} onRetryPolicy={() => void exportPolicy.refetch()}
              onRestoreFocus={() => {
                if (exportButtonRef.current && !exportButtonRef.current.disabled) exportButtonRef.current.focus();
                else actionFooterRef.current?.focus();
              }} />
          ) : null}
        </Can>
      </aside>
    </div>
  );
}
