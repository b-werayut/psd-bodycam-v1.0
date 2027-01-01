import { TriangleAlert } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useRouteError } from 'react-router-dom';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/i18n/useLanguage';
import { shouldReloadForUpdate } from '@/lib/appUpdate';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { cn } from '@/lib/utils';

function RouteErrorMessage({ nested }: { nested: boolean }) {
  const error = useRouteError();
  const { t } = useLanguage();
  useDocumentTitle(t('common.routeError.title'));
  const titleId = useId();
  if (import.meta.env.DEV) console.error(error);

  const Landmark = nested ? 'section' : 'main';

  return (
    <Landmark
      aria-labelledby={nested ? titleId : undefined}
      className={cn(
        'mx-auto flex w-full max-w-xl flex-col gap-4',
        nested ? 'py-8 sm:py-16' : 'min-h-screen justify-center p-6',
      )}
    >
      <Alert variant="destructive" feedbackScope="page">
        <TriangleAlert aria-hidden="true" />
        <AlertTitle id={titleId}>{t('common.routeError.title')}</AlertTitle>
        <AlertDescription>{t('common.routeError.description')}</AlertDescription>
      </Alert>
      <Button className="self-start" onClick={() => window.location.reload()}>{t('common.routeError.reload')}</Button>
    </Landmark>
  );
}

export function RouteErrorPage({ nested = false, loading }: { nested?: boolean; loading: ReactNode }) {
  const [upToDate, setUpToDate] = useState(false);

  useEffect(() => {
    let shown = true;
    void shouldReloadForUpdate().then((updated) => {
      if (!shown) return;
      if (updated) window.location.reload();
      else setUpToDate(true);
    });
    return () => {
      shown = false;
    };
  }, []);

  return upToDate ? <RouteErrorMessage nested={nested} /> : loading;
}
