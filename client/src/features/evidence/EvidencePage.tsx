import { skipToken, useQuery } from '@tanstack/react-query';
import { Download, TriangleAlert, VideoOff } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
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
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { formatDateTime } from '@/lib/time';
import { usePermission } from '@/lib/usePermission';
import { StreamPlayer } from '../streaming/components/StreamPlayer';
import { streamingApi, type RecordingFile } from '../streaming/streaming.api';
import { EvidenceDownloadStatus } from './components/EvidenceDownloadStatus';
import { RecordingDatePicker } from './components/RecordingDatePicker';
import { RecordingFileList } from './components/RecordingFileList';
import { RecordingSegmentsPanel, type SegmentsState } from './components/RecordingSegmentsPanel';
import {
  bangkokLocalInput,
  formatDuration,
  playableRecordingSegments,
  recordingSearchRangeFromParams,
  type EvidenceRange,
} from './evidenceRange';
import { loadCameraWorkOrders, workOrderRangeWithin } from './evidenceWorkOrders';
import { evidenceExportsApi } from './evidenceExports.api';
import { useEvidenceDownload } from './useEvidenceDownload';
import './evidence.css';

type SegmentScope = { kind: 'pending' } | { kind: 'all' } | { kind: 'work-order'; id: string };
type SelectedSegment = { file: RecordingFile; nonce: number };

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
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const searchRange = useMemo(() => recordingSearchRangeFromParams(params, now), [params, today]);
  const deviceId = params.get('deviceId')?.trim() ?? '';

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

  const context = `${deviceId}|${searchRange.from}|${searchRange.to}`;
  const [seen, setSeen] = useState(context);
  const [scope, setScope] = useState<SegmentScope>({ kind: 'pending' });
  const [selectedSegment, setSelectedSegment] = useState<SelectedSegment | null>(null);
  if (seen !== context) {
    setSeen(context);
    setScope({ kind: 'pending' });
    setSelectedSegment(null);
  }

  const availableWorkOrders = (cameraWorkOrders.data ?? []).filter((order) =>
    order.cameras.some((camera) => camera.deviceId === deviceId) && workOrderRangeWithin(order, searchRange) !== null);
  const workOrderId = scope.kind === 'work-order' ? scope.id : '';
  const selectedWorkOrder = availableWorkOrders.find((order) => order.id === workOrderId);
  const workOrderRange = selectedWorkOrder ? workOrderRangeWithin(selectedWorkOrder, searchRange) : null;
  const requestRange = scope.kind === 'all'
    ? searchRange
    : workOrderRange ? { from: workOrderRange.startAt, to: workOrderRange.endAt } : null;
  const recordings = useQuery({
    queryKey: ['evidence', 'recordings', deviceId, requestRange?.from, requestRange?.to],
    queryFn: requestRange ? () => streamingApi.recordings({ deviceId, ...requestRange }) : skipToken,
    enabled: device !== null,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
  const workOrderOptions = availableWorkOrders.map((order) => ({
    value: order.id,
    label: [order.workOrderNo, order.title].filter(Boolean).join(' · '),
  }));
  const chooseWorkOrder = (id: string) => {
    setScope(id ? { kind: 'work-order', id } : { kind: 'pending' });
    setSelectedSegment(null);
  };
  const showAllSegments = () => {
    if (scope.kind === 'all') return;
    setScope({ kind: 'all' });
    setSelectedSegment(null);
  };

  const go = (next: { deviceId?: string; range?: EvidenceRange }) => {
    const search = new URLSearchParams();
    const id = next.deviceId ?? deviceId;
    if (id) search.set('deviceId', id);
    const range = next.range ?? searchRange;
    search.set('from', range.from);
    search.set('to', range.to);
    setParams(search);
  };

  const segments: SegmentsState = !device
    ? { kind: 'idle' }
    : !requestRange
      ? { kind: 'choose-scope' }
      : recordings.isFetching
        ? { kind: 'loading' }
        : recordings.isError
          ? { kind: 'error', message: apiErrorOf(recordings.error, t).message }
          : recordings.data
            ? { kind: 'ready', files: playableRecordingSegments(recordings.data.data, requestRange) }
            : { kind: 'idle' };
  const selection = segments.kind === 'ready' && selectedSegment
    ? segments.files.find((file) => file.startAt === selectedSegment.file.startAt && file.endAt === selectedSegment.file.endAt) ?? null
    : null;
  const activeKey = selection ? `${selection.startAt}|${selection.endAt}` : null;
  const selectFile = (file: RecordingFile) => setSelectedSegment((current) => ({ file, nonce: (current?.nonce ?? 0) + 1 }));

  const canExport = usePermission('evidence:export');
  const exportPolicy = useQuery({
    queryKey: ['evidence', 'export-policy'],
    queryFn: evidenceExportsApi.policy,
    enabled: canExport,
    staleTime: 5 * 60_000,
  });
  const maxMinutes = exportPolicy.data?.maxMinutes ?? null;
  const rangeMinutes = selection ? selection.durationSeconds / 60 : null;
  const overCap = maxMinutes !== null && rangeMinutes !== null && rangeMinutes > maxMinutes;
  const download = useEvidenceDownload();
  const resetDownload = download.reset;
  useEffect(() => {
    resetDownload();
  }, [context, scope.kind, workOrderId, activeKey, resetDownload]);
  const requestExport = () => {
    if (!device || !selection || overCap) return;
    download.request({
      deviceCode: device.deviceCode,
      startAt: selection.startAt,
      endAt: selection.endAt,
    });
  };
  const exportBlocked = !selection || overCap;

  const retryRecordings = () => {
    if (device && requestRange) void recordings.refetch();
  };

  const cameraOptions = (devices.data ?? []).map((d) => ({
    value: d.id,
    label: d.name && d.name !== d.deviceCode ? `${d.deviceCode} · ${d.name}` : d.deviceCode,
  }));

  const noRecordings = segments.kind === 'ready' && segments.files.length === 0;
  const selectionLabel = selection
    ? bangkokDateOf(new Date(selection.startAt)) === bangkokDateOf(new Date(selection.endAt))
      ? `${bangkokLocalInput(selection.startAt).slice(11)} – ${bangkokLocalInput(selection.endAt).slice(11)}`
      : `${formatDateTime(selection.startAt, language, { seconds: true })} – ${formatDateTime(selection.endAt, language, { seconds: true })}`
    : '—';

  return (
    <div className="evidence-page mx-auto flex w-full flex-col gap-6">
      <PageHeader title={t('evidence.title')} description={t('evidence.description')} className="mb-0 [&_p]:max-w-none" />

      <div className="evidence-workspace grid gap-4 xl:grid-cols-[minmax(0,1.85fr)_minmax(360px,1fr)]">
        <div className="evidence-player min-w-0 overflow-hidden rounded-xl border border-border bg-card">
          {device && selection && selectedSegment ? (
            <StreamPlayer key={`${device.deviceCode}|${selection.startAt}|${selection.endAt}|${selectedSegment.nonce}`}
              device={{ deviceCode: device.deviceCode, deviceName: device.name }}
              playback={{ startAt: selection.startAt, endAt: selection.endAt }} errorFeedback="toast" />
          ) : (
            <Empty role="status" aria-label={t('evidence.player.stage')} className="stream-stage aspect-video w-full gap-0 rounded-none">
              <EmptyHeader className="max-w-lg">
                <EmptyMedia>
                  <VideoOff aria-hidden="true" size={44} strokeWidth={1.5} className="stream-stage__icon" />
                </EmptyMedia>
                <EmptyTitle className="stream-stage__title text-control font-medium">
                  {t('evidence.player.empty')}
                </EmptyTitle>
                <EmptyDescription className="stream-stage__hint text-caption">
                  {t(!device ? 'evidence.player.chooseCamera' : noRecordings ? 'evidence.player.emptyHint' : 'evidence.player.chooseFile')}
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
                  <RecordingDatePicker value={searchRange} now={now} onChange={(range) => go({ range })} />
                </Field>
              </div>
              <Field className="min-w-0">
                <FieldLabel htmlFor="evidence-work-order">{t('evidence.workOrder.label')}</FieldLabel>
                <SearchSelect id="evidence-work-order" value={workOrderId} onChange={chooseWorkOrder}
                  options={workOrderOptions} wrapOptions
                  placeholder={t(!device ? 'evidence.workOrder.pickCamera' : cameraWorkOrders.isFetching ? 'evidence.workOrder.loading' : 'evidence.workOrder.placeholder')}
                  emptyText={t('evidence.workOrder.empty')} clearLabel={t('evidence.workOrder.clear')}
                  disabled={!device || !canReadWorkOrders || cameraWorkOrders.isPending}
                  aria-describedby="evidence-work-order-hint" />
              </Field>
              <Button type="button" variant="outline" className="min-h-11 w-full whitespace-normal"
                disabled={!device} aria-pressed={scope.kind === 'all'} onClick={showAllSegments}>
                {t('evidence.segments.showAll')}
              </Button>
            </FieldGroup>
            <p id="evidence-work-order-hint" className={canReadWorkOrders ? 'sr-only' : 'mt-2 text-caption text-muted-foreground'}>
              {t(canReadWorkOrders ? 'evidence.workOrder.hint' : 'evidence.workOrder.noPermission')}
            </p>
            {cameraWorkOrders.isError ? (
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
          <section aria-labelledby="evidence-selection-title" className="evidence-inspector-section">
            <h2 id="evidence-selection-title" className="text-control font-semibold">{t('evidence.selection.title')}</h2>
            <dl aria-live="polite" className="mt-2 flex flex-col gap-1 text-control">
              <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
                <dt className="text-muted-foreground">{t('evidence.selection.range')}</dt>
                <dd className="font-medium tabular-nums">{selectionLabel}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">{t('evidence.selection.duration')}</dt>
                <dd className="font-medium tabular-nums">{selection ? formatDuration((Date.parse(selection.endAt) - Date.parse(selection.startAt)) / 1000) : '—'}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
                <dt className="text-muted-foreground">{t('evidence.selection.workOrder')}</dt>
                <dd className="min-w-0 break-all font-medium">{selectedWorkOrder?.workOrderNo ?? (selection ? selection.workOrder?.workOrderNo ?? t('evidence.unlinked') : '—')}</dd>
              </div>
            </dl>
          </section>
          <Separator />
          <RecordingFileList state={segments} activeKey={activeKey} filtered={workOrderRange !== null}
            showDate={bangkokDateOf(new Date(searchRange.from)) !== bangkokDateOf(new Date(Date.parse(searchRange.to) - 1))}
            onSelect={selectFile} onRetry={retryRecordings} />
          <Can permission="evidence:export">
            <div className="evidence-inspector-section evidence-action-footer shrink-0 border-t border-border bg-card">
              <Button type="button" variant="outline" className="min-h-11 w-full" onClick={requestExport} disabled={exportBlocked || download.requesting}>
                <Download data-icon="inline-start" aria-hidden="true" />{t('evidence.download.button')}
              </Button>
              <EvidenceDownloadStatus download={download} blocked={exportBlocked} onRequest={requestExport} />
              {maxMinutes !== null ? <p className="mt-2 text-caption text-muted-foreground">{t('evidence.download.cap', { n: maxMinutes })}</p> : null}
            </div>
          </Can>
        </aside>
      </div>

      <RecordingSegmentsPanel state={segments} range={requestRange ?? searchRange} activeKey={activeKey} onSelect={selectFile} />
    </div>
  );
}
