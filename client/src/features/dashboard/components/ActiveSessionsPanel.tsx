import { useEffect, useState, type CSSProperties } from 'react';

import { DataPanel } from '@/components/command-center';
import { DeviceStateBadge } from '@/components/status/DeviceStateBadge';
import { useLanguage } from '@/i18n/useLanguage';
import { formatTime } from '@/lib/time';
import { cn } from '@/lib/utils';
import type { DashboardOverview } from '../dashboard.api';
import { runningDuration } from '../dashboardFormat';
import { CameraName } from './CameraName';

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
  const listSize: CSSProperties & { '--sessions': number } = { '--sessions': sessions.length };

  return (
    <DataPanel
      title={`${t('dashboard.active.title')} (${sessions.length})`}
      className="flex flex-col"
      contentClassName="flex flex-1 flex-col p-0"
    >
      {sessions.length === 0 ? (
        <p className="my-auto px-4 pb-8 pt-4 text-center text-control text-muted-foreground">{t('dashboard.active.empty')}</p>
      ) : (
        <>
          <div aria-hidden="true" className={cn(columns, 'hidden overflow-y-auto border-y border-border bg-muted px-4 py-2 text-caption font-semibold text-ink [scrollbar-gutter:stable] md:grid')}>
            <span>{t('dashboard.active.camera')}</span>
            <span>{t('dashboard.active.status')}</span>
            <span>{t('dashboard.active.startTime')}</span>
            <span className="text-right">{t('dashboard.active.duration')}</span>
          </div>
          <ul tabIndex={0} aria-label={t('dashboard.active.title')} style={listSize} className="max-h-72 flex-1 divide-y divide-border overflow-y-auto overscroll-contain max-md:border-t max-md:border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:max-h-none md:min-h-[min(18rem,calc(var(--sessions)*3.5rem))] md:basis-0 md:[scrollbar-gutter:stable] xl:min-h-[min(13rem,calc(var(--sessions)*2.5rem))]">
            {sessions.map((session) => {
              const time = formatTime(session.startedAt, language);
              return (
                <li key={session.sessionId} className={cn(columns, 'grid min-h-14 grid-cols-[minmax(0,1fr)_auto] gap-y-1 px-4 py-2 xl:min-h-10 xl:py-1.5')}>
                  <CameraName name={session.deviceName} code={session.deviceCode} />
                  <div className="flex flex-col items-end md:items-start">
                    <DeviceStateBadge tint="attention" state={session.platformState} />
                  </div>
                  <span className="relative text-caption tabular-nums text-muted-foreground md:text-control">
                    <span className="md:sr-only">{t('dashboard.active.started', { time })}</span>
                    <span aria-hidden="true" className="hidden md:inline">{time}</span>
                  </span>
                  <span className="min-w-16 text-right text-control font-medium tabular-nums">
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
