import { useEffect, useState } from 'react';

import { DataPanel } from '@/components/command-center';
import { DeviceStateBadge } from '@/components/status/DeviceStateBadge';
import { Badge } from '@/components/ui/badge';
import { useLanguage } from '@/i18n/useLanguage';
import { normalizedDeviceName } from '@/lib/deviceName';
import { formatTime } from '@/lib/time';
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

  return (
    <DataPanel title={`${t('dashboard.active.title')} (${sessions.length})`}>
      {sessions.length === 0 ? (
        <p className="py-6 text-center text-control text-muted-foreground">{t('dashboard.active.empty')}</p>
      ) : (
        <ul tabIndex={0} aria-label={t('dashboard.active.title')} className="max-h-[18rem] divide-y divide-border overflow-y-auto overscroll-contain rounded-md [scrollbar-gutter:stable] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {sessions.map((session) => {
            const name = normalizedDeviceName(session.deviceName);
            const label = name ? `${session.deviceCode} · ${name}` : session.deviceCode;
            return (
              <li key={session.sessionId} className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 py-2">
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
              </li>
            );
          })}
        </ul>
      )}
    </DataPanel>
  );
}
