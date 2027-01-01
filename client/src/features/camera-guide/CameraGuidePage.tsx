import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { useId, useState } from 'react';

import { AsyncState } from '@/components/command-center/AsyncState';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/i18n/useLanguage';
import { queryErrorDescription } from '@/lib/queryErrorCopy';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { CAMERA_GUIDE_PATH, cameraGuideApi } from './cameraGuide.api';

export function CameraGuidePage() {
  const { t } = useLanguage();
  useDocumentTitle(t('cameraGuide.title'));
  const titleId = useId();
  const [shown, setShown] = useState(false);
  const guide = useQuery({ queryKey: ['camera-guide'], queryFn: cameraGuideApi.open, retry: false, staleTime: Infinity, gcTime: 0 });

  return (
    <section aria-labelledby={titleId} className="flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3 py-2 short-landscape:py-1 sm:px-4">
        <h1 id={titleId} className="min-w-0 text-subheading font-semibold text-ink lg:text-heading">{t('cameraGuide.title')}</h1>
        <Button asChild variant="outline">
          <a href={CAMERA_GUIDE_PATH} target="_blank" rel="noopener">
            <ExternalLink aria-hidden="true" />
            {t('cameraGuide.openFull')} <span className="sr-only">{t('cameraGuide.newTab')}</span>
          </a>
        </Button>
      </header>
      <div className="relative flex min-h-0 flex-1 flex-col">
        {shown ? null : (
          <AsyncState
            state={guide.isError ? 'error' : 'loading'}
            loadingLabel={t('cameraGuide.loading')}
            loadingVariant="map"
            className="flex-1"
            emptyTitle={t('cameraGuide.loading')}
            filteredEmptyTitle={t('cameraGuide.loading')}
            errorTitle={t('cameraGuide.loadFailed')}
            errorDescription={queryErrorDescription(guide.error, t)}
            retryLabel={t('common.retry')}
            onRetry={() => void guide.refetch()}
          />
        )}
        {guide.data ? (
          <iframe
            src={guide.data}
            title={t('cameraGuide.frameTitle')}
            onLoad={() => setShown(true)}
            className="absolute inset-0 size-full"
          />
        ) : null}
      </div>
    </section>
  );
}
