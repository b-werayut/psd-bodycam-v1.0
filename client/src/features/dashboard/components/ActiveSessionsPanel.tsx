import { Video } from 'lucide-react';
import { useEffect, useState } from 'react';

import { DataPanel } from '@/components/command-center';
import { DeviceStateBadge } from '@/components/status/DeviceStateBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LiveStreamDialog } from '@/features/streaming/components/LiveStreamDialog';
import { useLanguage } from '@/i18n/useLanguage';
import { normalizedDeviceName } from '@/lib/deviceName';
import { formatTime } from '@/lib/time';
import { usePermission } from '@/lib/usePermission';
import type { DashboardOverview } from '../dashboard.api';
import { runningDuration } from '../dashboardFormat';

type ActiveSession = DashboardOverview['activeSessions'][number];

function RunningDuration({ startedAt }: { startedAt: string }) {
  const { t } = useLanguage();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      {runningDuration(startedAt, now, {
        hours: (value) => t('dashboard.duration.hours', { value }),
        minutes: (value) => t('dashboard.duration.minutes', { value }),
      })}
    </>
  );
}

export function ActiveSessionsPanel({ sessions }: { sessions: ActiveSession[] }) {
  const { t, language } = useLanguage();
  const canWatch = usePermission('streaming:view-live');
  const [watching, setWatching] = useState<ActiveSession | null>(null);

  return (
    <DataPanel title={t('dashboard.active.title')}>
      {sessions.length === 0 ? (
        <p className="py-6 text-center text-control text-muted-foreground">{t('dashboard.active.empty')}</p>
      ) : (
        <ul tabIndex={0} aria-label={t('dashboard.active.title')} className="max-h-80 divide-y divide-border overflow-y-auto rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {sessions.map((session) => {
            const name = normalizedDeviceName(session.deviceName);
            const label = name ? `${session.deviceCode} · ${name}` : session.deviceCode;
            return (
              <li key={session.sessionId} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                <span className="min-w-0 flex-1 truncate text-control font-medium">{label}</span>
                <DeviceStateBadge state={session.platformState} />
                {session.idleOrCharging ? (
                  <Badge variant="warning">{t('dashboard.active.charging')}</Badge>
                ) : null}
                <span className="text-caption text-muted-foreground">
                  {t('dashboard.active.started', { time: formatTime(session.startedAt, language) })}
                </span>
                <span className="min-w-16 text-right text-control font-semibold tabular-nums">
                  <RunningDuration startedAt={session.startedAt} />
                </span>
                {canWatch && session.platformState === 'online' ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11"
                    aria-haspopup="dialog"
                    aria-label={t('dashboard.active.watchCamera', { camera: session.deviceCode })}
                    onClick={() => setWatching(session)}
                  >
                    <Video aria-hidden="true" className="size-4" />
                    {t('dashboard.active.watch')}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {watching ? (
        <LiveStreamDialog
          device={{ deviceCode: watching.deviceCode, deviceName: watching.deviceName, onlineStatus: 1 }}
          onClose={() => setWatching(null)}
        />
      ) : null}
    </DataPanel>
  );
}
