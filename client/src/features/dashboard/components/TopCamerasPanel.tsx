import { DataPanel } from '@/components/command-center';
import { useLanguage } from '@/i18n/useLanguage';
import type { DashboardOverview } from '../dashboard.api';
import { usageDuration, usageDurationLabels } from '../dashboardFormat';
import { CameraName } from './CameraName';

export function TopCamerasPanel({ cameras }: { cameras: DashboardOverview['usage']['topCameras'] }) {
  const { t } = useLanguage();
  const durationLabels = usageDurationLabels(t);
  const max = Math.max(1, ...cameras.map((camera) => camera.usageSeconds));

  return (
    <DataPanel title={t('dashboard.top.title')} className="flex flex-col" contentClassName="flex flex-1 flex-col pb-2">
      {cameras.length === 0 ? (
        <p className="my-auto pb-6 pt-2 text-center text-control text-muted-foreground">{t('dashboard.top.empty')}</p>
      ) : (
        <ol className="flex flex-1 list-decimal flex-col pl-5 text-control tabular-nums marker:text-caption marker:text-muted-foreground">
          {cameras.map((camera) => (
            <li key={camera.deviceId} className="flex-1 py-2 pl-1">
              <div className="flex items-baseline justify-between gap-3">
                <CameraName name={camera.deviceName} code={camera.deviceCode} />
                <span className="max-w-[52%] shrink-0 text-right text-caption font-medium text-ink">
                  {t(camera.sessions === 1 ? 'dashboard.top.rowOne' : 'dashboard.top.row', {
                    duration: usageDuration(camera.usageSeconds, durationLabels),
                    sessions: camera.sessions,
                  })}
                </span>
              </div>
              <div aria-hidden="true" className="mt-1.5 h-1.5 rounded-sm bg-muted">
                <div className="h-full rounded-r-sm bg-chart-1" style={{ width: `${(camera.usageSeconds / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </DataPanel>
  );
}
