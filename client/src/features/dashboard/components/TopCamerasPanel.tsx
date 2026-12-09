import { DataPanel } from '@/components/command-center';
import { useLanguage } from '@/i18n/useLanguage';
import { normalizedDeviceName } from '@/lib/deviceName';
import type { DashboardOverview } from '../dashboard.api';
import { usageDuration, usageDurationLabels } from '../dashboardFormat';

export function TopCamerasPanel({ cameras }: { cameras: DashboardOverview['usage']['topCameras'] }) {
  const { t } = useLanguage();
  const durationLabels = usageDurationLabels(t);

  return (
    <DataPanel title={t('dashboard.top.title')}>
      {cameras.length === 0 ? (
        <p className="py-6 text-center text-control text-muted-foreground">{t('dashboard.top.empty')}</p>
      ) : (
        <ol className="divide-y divide-border">
          {cameras.map((camera) => {
            const name = normalizedDeviceName(camera.deviceName);
            return (
              <li key={camera.deviceId} className="flex items-center justify-between gap-3 py-3">
                <span className="min-w-0 truncate text-control font-medium">
                  {name ? `${camera.deviceCode} · ${name}` : camera.deviceCode}
                </span>
                <span className="shrink-0 text-control tabular-nums text-muted-foreground">
                  {t(camera.sessions === 1 ? 'dashboard.top.rowOne' : 'dashboard.top.row', {
                    duration: usageDuration(camera.usageSeconds, durationLabels),
                    sessions: camera.sessions,
                  })}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </DataPanel>
  );
}
