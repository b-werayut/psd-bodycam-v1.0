import { DataPanel } from '@/components/command-center';
import { useLanguage } from '@/i18n/useLanguage';
import { normalizedDeviceName } from '@/lib/deviceName';
import type { DashboardOverview } from '../dashboard.api';
import { usageDuration, usageDurationLabels } from '../dashboardFormat';

export function TopCamerasPanel({ cameras }: { cameras: DashboardOverview['usage']['topCameras'] }) {
  const { t } = useLanguage();
  const durationLabels = usageDurationLabels(t);

  return (
    <DataPanel title={t('dashboard.top.title')} className="flex flex-col" contentClassName="flex flex-1 flex-col py-0">
      {cameras.length === 0 ? (
        <p className="my-auto py-6 text-center text-control text-muted-foreground">{t('dashboard.top.empty')}</p>
      ) : (
        <ol className="flex flex-1 list-decimal flex-col divide-y divide-border pl-5 text-control tabular-nums marker:font-semibold marker:text-muted-foreground">
          {cameras.map((camera) => {
            const name = normalizedDeviceName(camera.deviceName);
            return (
              <li key={camera.deviceId} className="flex-1 content-center py-2">
                <div className="flex items-center justify-between gap-3 pl-1">
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <span title={name ?? undefined} className="line-clamp-2 font-medium">{name || camera.deviceCode}</span>
                    {name && <span className="block text-caption text-muted-foreground">{camera.deviceCode}</span>}
                  </div>
                  <span className="max-w-[48%] shrink-0 text-right text-caption font-medium text-ink xl:text-control">
                    {t(camera.sessions === 1 ? 'dashboard.top.rowOne' : 'dashboard.top.row', {
                      duration: usageDuration(camera.usageSeconds, durationLabels),
                      sessions: camera.sessions,
                    })}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </DataPanel>
  );
}
