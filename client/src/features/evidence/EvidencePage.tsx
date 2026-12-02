import { useQuery } from '@tanstack/react-query';
import { Download, Play, TriangleAlert, VideoOff } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { PageHeader } from '@/components/command-center';
import { Can } from '@/components/Can';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Separator } from '@/components/ui/separator';
import { SearchSelect } from '@/components/ui/search-select';
import { bangkokDateOf } from '@/features/tracking-history/historyRange';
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
  const [params, setParams] = useSearchParams();
  const now = useNow();
  const today = bangkokDateOf(now);
  const dates = recordingDatesFromParams(params, now);
  const deviceId = params.get('deviceId')?.trim() ?? '';
  const cameraDateContext = `${deviceId}|${dates.fromDay}|${dates.toDay}|${today}`;
  // Work-order selection changes playback bounds, not the loaded recording list.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const searchRange = useMemo(() => recordingDateRange(dates, now), [deviceId, dates.fromDay, dates.toDay, today]);

  const devices = useQuery({ queryKey: ['evidence', 'devices'], queryFn: streamingApi.devices });
  const device = devices.data?.find((d) => d.id === deviceId) ?? null;

  const canReadWorkOrders = usePermission('work-orders:read');
  const cameraWorkOrders = useQuery({
    queryKey: ['evidence', 'work-orders', deviceId],
    queryFn: () => loadCameraWorkOrders(deviceId),
    enabled: device !== null && canReadWorkOrders,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const availableWorkOrders = canReadWorkOrders && cameraWorkOrders.data !== undefined
    ? cameraWorkOrders.data.filter((order) =>
      order.cameras.some((camera) => camera.deviceId === deviceId) && workOrderRangeWithin(order, searchRange) !== null)
    : null;
  const context = `${cameraDateContext}|${searchRange.from}|${searchRange.to}`;
  const [seen, setSeen] = useState(context);
  const [segmentChoice, setSegmentChoice] = useState<SegmentChoice | null>(null);
  const [playingSegment, setPlayingSegment] = useState<RecordingFile | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportRange, setExportRange] = useState<EvidenceRange | null>(null);
  const exportButtonRef = useRef<HTMLButtonElement>(null);
  const actionFooterRef = useRef<HTMLDivElement>(null);
  if (seen !== context) {
    setSeen(context);
    setSegmentChoice(null);
    setPlayingSegment(null);
    setExportOpen(false);
    setExportRange(null);
  }
  const selectedWorkOrder = segmentChoice?.kind === 'work-order'
    ? availableWorkOrders?.find((order) => order.id === segmentChoice.workOrderId) ?? null : null;
  const workOrderRange = selectedWorkOrder ? workOrderRangeWithin(selectedWorkOrder, searchRange) : null;

  const recordings = useQuery({
    queryKey: ['evidence', 'recordings', deviceId, searchRange.from, searchRange.to],
    queryFn: () => streamingApi.recordings({ deviceId, ...searchRange }),
    enabled: device !== null,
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
    search.set('fromDate', range.fromDay);
    search.set('toDate', range.toDay);
    setParams(search);
  };

  const segments: SegmentsState = !device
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
  const playSelection = () => {
    if (!selection || alreadyOpened || playbackTooLong) return;
    setPlayingSegment(selection);
  };

  const canExport = usePermission('evidence:export');
  const exportPolicy = useQuery({
    queryKey: ['evidence', 'export-policy'],
    queryFn: evidenceExportsApi.policy,
    enabled: canExport,
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const maxMinutes = exportPolicy.data?.maxMinutes ?? null;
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
  const requestExport = (range: EvidenceRange) => {
    if (!device || !selection || !canExport || !exportPolicy.data) return;
    setExportRange(range);
    setExportOpen(false);
    download.request({ deviceCode: device.deviceCode, startAt: range.from, endAt: range.to });
  };
  const exportBlocked = !selection || download.requesting;

  const retryRecordings = () => {
    if (device) void recordings.refetch();
  };

  const cameraOptions = (devices.data ?? []).map((d) => ({
    value: d.id,
    label: d.name && d.name !== d.deviceCode ? `${d.deviceCode} · ${d.name}` : d.deviceCode,
  }));

  const noRecordings = segments.kind === 'ready' && segments.files.length === 0;

  return (
    <div className="evidence-page mx-auto flex w-full flex-col gap-6">
      <PageHeader title={t('evidence.title')} description={t('evidence.description')} className="mb-0 [&_p]:max-w-none" />

      <div className="evidence-workspace grid gap-4 xl:grid-cols-[minmax(0,1.85fr)_minmax(360px,1fr)]">
        <div className="evidence-player min-w-0 overflow-hidden rounded-xl border border-border bg-card">
          {devices.isPending ? (
            <LoadingSkeleton variant="media" loadingLabel={t('common.loading')} className="aspect-video" />
          ) : device && playingSegment ? (
            <StreamPlayer key={`${device.deviceCode}|${playingSegment.startAt}|${playingSegment.endAt}`}
              device={{ deviceCode: device.deviceCode, deviceName: device.name }}
              playback={{ startAt: playingSegment.startAt, endAt: playingSegment.endAt }} hideIdleHint hideAuditNotice errorFeedback="toast" />
          ) : (
            <Empty role="status" aria-label={t('evidence.player.stage')} className="stream-stage aspect-video w-full gap-0 rounded-none">
              <EmptyHeader className="max-w-lg">
                <EmptyMedia>
                  <VideoOff aria-hidden="true" size={44} strokeWidth={1.5} className="stream-stage__icon" />
                </EmptyMedia>
                <EmptyTitle className="stream-stage__title text-control font-medium">
                  {t(selection ? 'evidence.player.readyTitle' : 'evidence.player.empty')}
                </EmptyTitle>
                <EmptyDescription className="stream-stage__hint text-caption">
                  {t(!device ? 'evidence.player.chooseCamera' : noRecordings ? 'evidence.player.emptyHint' : selection ? selectedWorkOrder ? 'evidence.player.workOrderSelectionReady' : 'evidence.player.selectionReady' : 'evidence.player.chooseFile')}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </div>

        <aside aria-label={t('evidence.controls.title')} className="evidence-inspector flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
          <div className="evidence-inspector-section evidence-search">
            <FieldGroup className="gap-2">
              <div className="evidence-search-camera-date grid gap-3">
                <Field className="min-w-0">
                  <FieldLabel htmlFor="evidence-camera">{t('evidence.camera')}</FieldLabel>
                  <SearchSelect id="evidence-camera" value={device?.id ?? ''} onChange={(value) => go({ deviceId: value })}
                    options={cameraOptions} placeholder={t('evidence.cameraPlaceholder')} emptyText={t('evidence.cameraNone')}
                    clearLabel={t('common.pickerClear')} disabled={devices.isPending} />
                </Field>
                <Field className="min-w-0">
                  <FieldLabel htmlFor="evidence-day">{t('evidence.day')}</FieldLabel>
                  <RecordingDatePicker value={dates} now={now} onChange={(dates) => go({ dates })} />
                </Field>
              </div>
              <Field className="min-w-0">
                <FieldLabel htmlFor="evidence-work-order">{t('evidence.workOrder.label')}</FieldLabel>
                <SearchSelect id="evidence-work-order" value={selectedWorkOrder?.id ?? ''}
                  onChange={(id) => setSegmentChoice(id ? { kind: 'work-order', workOrderId: id } : null)}
                  options={(availableWorkOrders ?? []).map((order) => ({ value: order.id, label: [order.workOrderNo, order.title].filter(Boolean).join(' · ') }))}
                  wrapOptions placeholder={t(!device ? 'evidence.workOrder.pickCamera' : !canReadWorkOrders ? 'evidence.workOrder.noPermission' : cameraWorkOrders.isPending ? 'evidence.workOrder.loading' : 'evidence.workOrder.searchPlaceholder')}
                  emptyText={t('evidence.workOrder.noMatches')} clearLabel={t('evidence.workOrder.clearFilter')}
                  disabled={!device || !canReadWorkOrders || cameraWorkOrders.isPending} />
              </Field>
            </FieldGroup>
            {selectedWorkOrder && segments.kind === 'ready' && !selection ? <p role="status" className="mt-2 text-caption text-muted-foreground">{t('evidence.segments.emptyWorkOrder')}</p> : null}
            {device && !canReadWorkOrders ? (
              <p className="mt-2 text-caption text-muted-foreground">{t('evidence.workOrder.noPermission')}</p>
            ) : device && canReadWorkOrders && cameraWorkOrders.isPending ? (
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
                <AlertDescription>{apiErrorOf(devices.error, t).message}</AlertDescription>
              </Alert>
            ) : null}
          </div>
          <Separator />
          <RecordingFileList state={segments} activeKey={activeKey} workOrders={availableWorkOrders}
            selectedWorkOrderId={selectedWorkOrder?.id ?? null} onSelect={selectFile}
            onSelectWorkOrder={(workOrderId) => setSegmentChoice({ kind: 'work-order', workOrderId })} onRetry={retryRecordings} />
          <div ref={actionFooterRef} tabIndex={-1} className="evidence-inspector-section evidence-action-footer shrink-0 border-t border-border bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {selection && selectedWorkOrder ? <p aria-live="polite" className="mb-2 text-caption tabular-nums text-muted-foreground">{t('evidence.workOrder.selectedSegmentRange', { no: selectedWorkOrder.workOrderNo, range: recordingClock(selection, language, { includeDate: dates.fromDay !== dates.toDay }) })}</p> : null}
            {playbackTooLong ? <p role="status" className="mb-2 text-caption text-destructive">{t('evidence.workOrder.playbackTooLong')}</p> : null}
            <div className="evidence-action-buttons grid gap-2">
              <Button type="button" className={canExport ? "min-h-11 w-full" : "col-span-full min-h-11 w-full"} onClick={playSelection} disabled={!selection || alreadyOpened || playbackTooLong}>
                <Play data-icon="inline-start" aria-hidden="true" />{t('evidence.play')}
              </Button>
              <Can permission="evidence:export">
                <Button ref={exportButtonRef} type="button" variant="outline" className="min-h-11 w-full" onClick={() => setExportOpen(true)} disabled={exportBlocked}>
                  <Download data-icon="inline-start" aria-hidden="true" />{t('evidence.download.button')}
                </Button>
              </Can>
            </div>
            <Can permission="evidence:export">
              {exportRange ? <p className="mt-2 text-caption tabular-nums text-muted-foreground">{t('evidence.download.chosenRange', { range: recordingClock({ startAt: exportRange.from, endAt: exportRange.to }, language, { includeDate: dates.fromDay !== dates.toDay }) })}</p> : null}
              <EvidenceDownloadStatus download={download} name={downloadName} blocked={exportBlocked} onRequest={() => setExportOpen(true)} />
              {maxMinutes !== null ? <p className="mt-2 text-caption text-muted-foreground">{t('evidence.download.cap', { n: maxMinutes })}</p> : null}
              {exportOpen && selection ? (
                <EvidenceExportDialog segment={selection} initialRange={exportRange}
                  policy={exportPolicy.data ? { kind: 'ready', maxMinutes: exportPolicy.data.maxMinutes } : exportPolicy.isError ? { kind: 'error' } : { kind: 'loading' }}
                  onClose={() => setExportOpen(false)} onConfirm={requestExport} onRetryPolicy={() => void exportPolicy.refetch()}
                  onRestoreFocus={() => {
                    if (exportButtonRef.current && !exportButtonRef.current.disabled) exportButtonRef.current.focus();
                    else actionFooterRef.current?.focus();
                  }} />
              ) : null}
            </Can>
          </div>
        </aside>
      </div>

      <RecordingSegmentsPanel state={segments} range={searchRange} activeKey={activeKey} selectedRange={selection} onSelect={selectFile} />
    </div>
  );
}
