import { Copy, MapPinOff } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';

import { actionToast } from '@/components/ui/action-toast';
import { LoadingSkeleton } from '@/components/command-center/LoadingSkeleton';
import { Button } from '@/components/ui/button';
import { isStaleFix } from '@/features/tracking/positionAge';
import { useLivePositions } from '@/features/tracking/useLivePositions';
import { useLanguage } from '@/i18n/useLanguage';
import { formatDateTime } from '@/lib/time';
import { usePermission } from '@/lib/usePermission';
import { cn } from '@/lib/utils';

const CameraPositionMap = lazy(() => import('./CameraPositionMap'));

const messageClassName = 'grid min-h-48 flex-1 place-content-center justify-items-center gap-2 px-5 py-6 text-center text-sm text-muted-foreground';

function CameraLocation({ deviceId }: { deviceId: string }) {
  const { t, language } = useLanguage();
  const { devices, fixActiveSeconds, isPending, isError, refetch } = useLivePositions();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const camera = devices.find((device) => device.id === deviceId);
  const loading = <LoadingSkeleton loadingLabel={t('workOrders.liveMap.loading')} variant="map" className="min-h-48 flex-1" />;
  if (!camera || camera.lat === null || camera.lng === null || camera.lastFixAt === null) {
    if (isPending) return <div data-slot="location-map" className="flex min-h-48 flex-1">{loading}</div>;
    if (isError) {
      return <div data-slot="location-map" className={messageClassName}>
        <p role="status">{t('workOrders.liveMap.failed')}</p>
        <Button variant="outline" size="sm" onClick={() => void refetch()}>{t('common.retry')}</Button>
      </div>;
    }
    return <div data-slot="location-map" className={messageClassName}>
      <MapPinOff aria-hidden="true" className="size-6" />
      <p role="status">{t('workOrders.liveMap.noFix')}</p>
    </div>;
  }

  const stale = isStaleFix(camera.lastFixAt, fixActiveSeconds, now);
  const coordinates = `${camera.lat.toFixed(6)}, ${camera.lng.toFixed(6)}`;
  const copyCoordinates = async () => {
    try {
      await navigator.clipboard.writeText(coordinates);
      actionToast.success(t('tracking.card.copySuccess'));
    } catch {
      actionToast.error(t('tracking.card.copyFailed'));
    }
  };

  return (
    <>
      <div data-slot="location-map" className="relative flex min-h-56 flex-1 overflow-hidden rounded-lg border border-border bg-muted sm:min-h-64 lg:min-h-0">
        <Suspense fallback={loading}>
          <CameraPositionMap
            lat={camera.lat}
            lng={camera.lng}
            stale={stale}
            state={camera.platformState}
            label={t('workOrders.liveMap.marker', { camera: camera.name?.trim() || camera.deviceCode })}
          />
        </Suspense>
      </div>
      <div data-slot="location-fix" className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-3">
        <div className="min-w-0 flex-1 space-y-1.5 text-caption">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <span aria-hidden="true" className={cn('size-2 rounded-full', stale ? 'bg-muted-foreground' : 'bg-success')} />
              {t(stale ? 'workOrders.liveMap.lastKnown' : 'workOrders.liveMap.recent')}
            </span>
            <time dateTime={camera.lastFixAt} className="tabular-nums text-muted-foreground">
              {formatDateTime(camera.lastFixAt, language, { seconds: true })}
            </time>
          </div>
          <p className="nwl-mono break-words text-sm text-foreground">{coordinates}</p>
        </div>
        <Button type="button" variant="outline" size="icon" className="shrink-0 text-muted-foreground"
          aria-label={t('tracking.card.copyCoordinates')} title={t('tracking.card.copyCoordinates')}
          onClick={() => void copyCoordinates()}>
          <Copy aria-hidden="true" />
        </Button>
      </div>
    </>
  );
}

export function WorkOrderLiveCameraLocation({ deviceId }: { deviceId: string | null }) {
  const { t } = useLanguage();
  const canTrack = usePermission('tracking:view');
  return (
    <section aria-label={t('workOrders.liveMap.title')} className="work-order-live-dialog__location flex min-w-0 flex-col gap-2.5">
      {canTrack && deviceId ? <CameraLocation deviceId={deviceId} /> : (
        <p data-slot="location-map" className={messageClassName}>{t(canTrack ? 'workOrders.liveMap.noFix' : 'workOrders.liveMap.noPermission')}</p>
      )}
    </section>
  );
}
