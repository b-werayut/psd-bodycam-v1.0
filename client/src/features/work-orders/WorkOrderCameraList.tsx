import { Video } from 'lucide-react';

import { ToolButton } from '@/components/command-center';
import { DeviceStateBadge } from '@/components/status/DeviceStateBadge';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/i18n/useLanguage';
import { usePermission } from '@/lib/usePermission';
import type { WorkOrderCamera } from './workOrders.api';

type WatchableCamera = WorkOrderCamera & { deviceId: string; deviceCode: string };
const isWatchable = (camera: WorkOrderCamera): camera is WatchableCamera =>
  Boolean(camera.deviceId && camera.deviceCode) && camera.platformState === 'online';

export function WorkOrderCameraList({ cameras, detailed = false, onWatch }: {
  cameras: WorkOrderCamera[];
  detailed?: boolean;
  onWatch?: ((camera: WorkOrderCamera & { deviceCode: string }, trigger: HTMLElement) => void) | undefined;
}) {
  const { t } = useLanguage();
  const canWatch = usePermission('streaming:view-live');
  const watch = (camera: WatchableCamera, event: { stopPropagation: () => void; currentTarget: HTMLElement }) => {
    event.stopPropagation();
    onWatch?.(camera, event.currentTarget);
  };
  const watchable = (camera: WorkOrderCamera): camera is WatchableCamera =>
    Boolean(onWatch) && canWatch && isWatchable(camera);
  if (cameras.length === 0) {
    return <span className="text-control text-muted-foreground">{t('workOrders.noCameras')}</span>;
  }
  if (detailed) {
    return <ul className="divide-y divide-border">
      {cameras.map((camera) => {
        const name = camera.name?.trim();
        const code = camera.deviceCode ?? camera.deviceRef;
        return <li key={camera.deviceRef} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
          <div className="min-w-0 flex-1">
            <p className="text-control font-medium [overflow-wrap:anywhere]">{name || code}</p>
            {name ? <p className="nwl-mono break-all text-caption text-muted-foreground">{code}</p> : null}
          </div>
          {camera.deviceId ? (
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-2">
              <DeviceStateBadge state={camera.platformState} />
              {watchable(camera) ? (
                <Button type="button" variant="outline" size="sm" aria-haspopup="dialog"
                  aria-label={t('workOrders.camera.watch', { camera: code })}
                  onClick={(event) => watch(camera, event)}>
                  <Video aria-hidden="true" />{t('workOrders.camera.watchShort')}
                </Button>
              ) : null}
            </div>
          ) : (
            <span className="text-caption text-muted-foreground">{t('workOrders.camera.notFound')}</span>
          )}
        </li>;
      })}
    </ul>;
  }
  return (
    <ul className="flex flex-col gap-1">
      {cameras.map((camera) => (
        <li key={camera.deviceRef} className="flex h-11 min-w-0 items-center gap-2 text-control">
          {camera.deviceId ? (
            <>
              <div data-slot="camera-identity" className="flex min-w-0 flex-col items-start">
                <span className="max-w-full truncate text-control font-medium" title={camera.name?.trim() || camera.deviceCode || camera.deviceRef}>
                  {camera.name?.trim() || camera.deviceCode || camera.deviceRef}
                </span>
                <DeviceStateBadge tint="never" state={camera.platformState} />
              </div>
              {watchable(camera) ? (
                <ToolButton type="button" tone="view" aria-haspopup="dialog"
                  aria-label={t('workOrders.camera.watch', { camera: camera.deviceCode })}
                  onClick={(event) => watch(camera, event)}>
                  <Video aria-hidden="true" />
                </ToolButton>
              ) : null}
            </>
          ) : (
            <span className="line-clamp-2 text-caption text-muted-foreground [overflow-wrap:anywhere]" title={camera.deviceRef}>
              {camera.deviceRef} · {t('workOrders.camera.notFound')}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
