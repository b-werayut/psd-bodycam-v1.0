import { Download, TriangleAlert } from 'lucide-react';

import { Can } from '@/components/Can';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/i18n/useLanguage';
import { formatFileSize } from '../evidenceDownload';
import { formatDuration } from '../evidenceRange';
import type { useEvidenceDownload } from '../useEvidenceDownload';

export function EvidenceDownloadStatus({ download, name, blocked, onRequest }: {
  download: ReturnType<typeof useEvidenceDownload>;
  name: string;
  blocked: boolean;
  onRequest: () => void;
}) {
  const { t } = useLanguage();
  const fileSize = formatFileSize(download.view?.fileSizeBytes ?? null);
  const short = download.view?.incomplete ? download.view : null;

  if (!download.requesting && download.state === 'idle') return null;

  return (
    <section aria-labelledby="evidence-download-title" className="mt-3 flex min-w-0 flex-col gap-2">
      <h2 id="evidence-download-title" className="text-control font-semibold">{t('evidence.download.title')}</h2>
      <div aria-live="polite" className="min-w-0 text-control">
        {download.requesting ? (
          <p>{t('evidence.download.requesting')}</p>
        ) : null}
        {download.state === 'queued' ? <p>{t('evidence.download.queued')}</p> : null}
        {download.state === 'processing' ? (
          <div className="flex flex-col gap-2">
            <p>{t('evidence.download.processing', { n: download.progress })}</p>
            <div role="progressbar" aria-label={t('evidence.download.title')}
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={download.progress}
              className="h-1.5 overflow-hidden rounded-full bg-border">
              <div className="h-full bg-primary transition-[width] duration-slow motion-reduce:transition-none dark:bg-link" style={{ width: `${download.progress}%` }} />
            </div>
          </div>
        ) : null}
        {download.state === 'ready' ? (
          <div className="flex min-w-0 flex-col items-start gap-2">
            <p className="font-medium">{t('evidence.download.ready')}</p>
            {short ? (
              <p className="flex items-start gap-2 text-caption">
                <TriangleAlert aria-hidden="true" className="mt-px size-4 shrink-0 text-warning-foreground" />
                <span className="min-w-0 break-words">
                  {t('evidence.download.incomplete', {
                    got: formatDuration(short.mediaSeconds),
                    asked: formatDuration((Date.parse(short.endAt) - Date.parse(short.startAt)) / 1000),
                  })}
                </span>
              </p>
            ) : null}
            <Can permission="evidence:download"
              fallback={<p className="text-muted-foreground">{t('evidence.download.noPermission')}</p>}>
              <Button type="button" size="sm" className="h-auto max-w-full whitespace-normal py-2 text-left"
                onClick={download.download} disabled={download.downloading}>
                <Download aria-hidden="true" className="size-4 shrink-0" />
                <span className="min-w-0 break-words">
                  {t('evidence.download.file', { name })}
                  {fileSize ? ` (${fileSize})` : ''}
                </span>
              </Button>
            </Can>
            {short ? (
              <Button type="button" size="sm" variant="outline" onClick={onRequest} disabled={blocked}>
                {t('evidence.download.again')}
              </Button>
            ) : null}
          </div>
        ) : null}
        {download.state === 'failed' ? (
          <div className="flex flex-col items-start gap-2">
            <p className="font-medium text-destructive">{t('evidence.download.failed')}</p>
            {download.error ? <p className="break-words">{download.error}</p> : null}
            <Button type="button" size="sm" variant="outline" onClick={onRequest} disabled={blocked}>
              {t('evidence.download.retry')}
            </Button>
          </div>
        ) : null}
        {download.state === 'expired' ? (
          <div className="flex flex-col items-start gap-2">
            <p className="font-medium">{t('evidence.download.expired')}</p>
            <Button type="button" size="sm" variant="outline" onClick={onRequest} disabled={blocked}>
              {t('evidence.download.again')}
            </Button>
          </div>
        ) : null}
        {download.state === 'ready' && download.error ? (
          <p role="alert" className="mt-2 break-words text-destructive">{download.error}</p>
        ) : null}
      </div>
    </section>
  );
}
