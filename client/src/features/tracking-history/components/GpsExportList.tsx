import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  formatFileSize,
  resolveDownloadUrl,
  stateOfStatus,
  triggerBrowserDownload,
  type DownloadState,
} from '@/features/evidence/evidenceDownload';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { API_BASE } from '@/lib/apiClient';
import { apiErrorOf } from '@/lib/apiError';
import type { Language } from '@/i18n/types';
import { formatDayMonthYear, formatTime } from '@/lib/time';
import { MY_GPS_EXPORTS_KEY, gpsExportsApi, type GpsExportView } from '../gpsExports.api';
import { useMyGpsExports } from '../useMyGpsExports';

const STATUS_KEY: Record<DownloadState, TranslationKey> = {
  idle: 'tracking.export.status.queued',
  queued: 'tracking.export.status.queued',
  processing: 'tracking.export.status.processing',
  ready: 'tracking.export.status.ready',
  failed: 'tracking.export.status.failed',
  expired: 'tracking.export.status.expired',
};

function periodLabel(row: GpsExportView, language: Language): string {
  const firstDay = formatDayMonthYear(row.startAt ?? row.fromDate, language);
  const lastDay = formatDayMonthYear(row.endAt ?? row.toDate, language);
  if (!row.startAt || !row.endAt) return firstDay === lastDay ? firstDay : `${firstDay} – ${lastDay}`;
  const startTime = formatTime(row.startAt, language, { seconds: true });
  const endTime = formatTime(row.endAt, language, { seconds: true });
  return firstDay === lastDay
    ? `${firstDay} · ${startTime} – ${endTime}`
    : `${firstDay} ${startTime} – ${lastDay} ${endTime}`;
}

export function GpsExportList() {
  const { t, language } = useLanguage();
  const queryClient = useQueryClient();
  const exports = useMyGpsExports();
  const download = useMutation({
    mutationFn: (id: string) => gpsExportsApi.ticket(id),
    onSuccess: (ticket) => triggerBrowserDownload(resolveDownloadUrl(ticket.url, API_BASE), ticket.fileName),
    onError: () => queryClient.invalidateQueries({ queryKey: MY_GPS_EXPORTS_KEY }),
  });
  const rows = exports.data?.data ?? [];

  return (
    <section aria-labelledby="gps-export-mine-title" className="flex min-w-0 flex-col gap-2 border-t border-border pt-4">
      <h3 id="gps-export-mine-title" className="text-control font-semibold text-ink">{t('tracking.export.mine')}</h3>
      {download.isError ? (
        <p role="alert" className="break-words text-caption text-destructive">{apiErrorOf(download.error, t).message}</p>
      ) : null}
      {exports.isPending ? (
        <div role="status" aria-label={t('common.loading')} aria-busy="true">
          <Skeleton aria-hidden="true" className="h-14 w-full" />
        </div>
      ) : exports.isError && !exports.data ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-caption text-destructive">
          <p>{t('tracking.export.loadFailed')}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void exports.refetch()}>{t('common.retry')}</Button>
        </div>
      ) : rows.length === 0 ? (
        <p className="text-caption text-muted-foreground">{t('tracking.export.empty')}</p>
      ) : (
        <ul tabIndex={0} aria-labelledby="gps-export-mine-title"
          className="flex max-h-56 flex-col divide-y divide-border overflow-y-auto overscroll-contain rounded-md pr-1 [scrollbar-gutter:stable] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {rows.map((row) => {
            const state = stateOfStatus(row.status);
            const progress = Math.max(0, Math.min(100, row.progress));
            const size = state === 'ready' ? formatFileSize(row.fileSizeBytes) : null;
            const titleId = `gps-export-${row.id}`;
            return (
              <li key={row.id} className="flex min-w-0 items-start justify-between gap-3 py-3">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p id={titleId} className="text-control font-medium tabular-nums">
                    {periodLabel(row, language)}
                  </p>
                  <p className="flex flex-wrap items-center gap-x-1.5 text-caption text-muted-foreground">
                    <span>{t('tracking.export.deviceCount', { n: row.deviceCount })}</span>
                    <span aria-hidden="true">·</span>
                    <span className={state === 'failed' ? 'font-medium text-destructive' : state === 'ready' ? 'font-medium text-foreground' : undefined}>
                      {t(STATUS_KEY[state], { progress })}
                    </span>
                    {size ? <><span aria-hidden="true">·</span><span className="tabular-nums">{size}</span></> : null}
                  </p>
                  {state === 'processing' ? (
                    <div role="progressbar" aria-labelledby={titleId} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}
                      className="mt-1 h-1.5 overflow-hidden rounded-sm bg-muted">
                      <div className="h-full rounded-r-sm bg-chart-1" style={{ width: `${progress}%` }} />
                    </div>
                  ) : null}
                  {state === 'failed' && row.errorMessage ? <p className="break-words text-caption">{row.errorMessage}</p> : null}
                </div>
                {state === 'ready' ? (
                  <Button type="button" size="sm" variant="outline" aria-describedby={titleId}
                    disabled={download.isPending && download.variables === row.id}
                    onClick={() => download.mutate(row.id)}>
                    <Download aria-hidden="true" />{t('tracking.export.download')}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
