import { useEffect, useState } from 'react';

import { DataPanel } from '@/components/command-center';
import { DeviceStateBadge } from '@/components/status/DeviceStateBadge';
import { Badge } from '@/components/ui/badge';
import { useLanguage } from '@/i18n/useLanguage';
import { normalizedDeviceName } from '@/lib/deviceName';
import { formatTime } from '@/lib/time';
import { cn } from '@/lib/utils';
import type { DashboardOverview } from '../dashboard.api';
import { runningDuration } from '../dashboardFormat';

type ActiveSession = DashboardOverview['activeSessions'][number];

const columns = 'items-center gap-x-3 md:grid-cols-[minmax(0,1fr)_6.5rem_4rem_5rem] xl:grid-cols-[minmax(0,1fr)_8rem_5rem_6rem]';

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
    <DataPanel
      title={`${t('dashboard.active.title')} (${sessions.length})`}
      className="flex flex-col"
      contentClassName="flex flex-1 flex-col p-0"
    >
      {sessions.length === 0 ? (
        <p className="my-auto p-6 text-center text-control text-muted-foreground">{t('dashboard.active.empty')}</p>
      ) : (
        <>
          <div aria-hidden="true" className={cn(columns, 'hidden overflow-y-auto border-b border-border bg-muted/60 px-4 py-2 text-caption font-medium text-muted-foreground [scrollbar-gutter:stable] md:grid')}>
            <span>{t('dashboard.active.camera')}</span>
            <span>{t('dashboard.active.status')}</span>
            <span>{t('dashboard.active.startTime')}</span>
            <span className="text-right">{t('dashboard.active.duration')}</span>
          </div>
          <ul tabIndex={0} aria-label={t('dashboard.active.title')} className="max-h-[18rem] flex-1 divide-y divide-border overflow-y-auto overscroll-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:[scrollbar-gutter:stable] [@media(min-width:1280px)_and_(min-height:1080px)]:max-h-[22rem]">
            {sessions.map((session) => {
              const name = normalizedDeviceName(session.deviceName);
              const time = formatTime(session.startedAt, language);
              return (
                <li key={session.sessionId} className={cn(columns, 'grid min-h-14 grid-cols-[minmax(0,1fr)_auto] gap-y-1 px-4 py-2.5 md:only:h-full')}>
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <span title={name ?? undefined} className="line-clamp-2 text-control font-semibold">{name || session.deviceCode}</span>
                    {name && <span className="block text-caption tabular-nums text-muted-foreground">{session.deviceCode}</span>}
                  </div>
                  <div className="flex flex-col items-end gap-1 md:items-start">
                    <DeviceStateBadge state={session.platformState} />
                    {session.idleOrCharging ? (
                      <Badge variant="warning" className="rounded-md px-2 font-medium">{t('dashboard.active.charging')}</Badge>
                    ) : null}
                  </div>
                  <span className="relative text-caption tabular-nums text-muted-foreground md:text-control">
                    <span className="md:sr-only">{t('dashboard.active.started', { time })}</span>
                    <span aria-hidden="true" className="hidden md:inline">{time}</span>
                  </span>
                  <span className="min-w-16 text-right text-control font-semibold tabular-nums">
                    <RunningDuration startedAt={session.startedAt} />
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </DataPanel>
  );
}
