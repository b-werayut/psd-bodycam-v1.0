import type { CSSProperties } from 'react';

import { DataPanel } from '@/components/command-center';
import { useLanguage } from '@/i18n/useLanguage';
import { formatDayMonth, formatDayMonthYear } from '@/lib/time';
import type { DashboardOverview } from '../dashboard.api';
import { usageDuration, usageDurationLabels } from '../dashboardFormat';

export function UsageHistoryPanel({ days }: { days: DashboardOverview['usage']['days'] }) {
  const { t, language } = useLanguage();
  const durationLabels = usageDurationLabels(t);
  const max = Math.max(0, ...days.map((day) => day.usageSeconds));

  return (
    <DataPanel
      title={t('dashboard.usage.title')}
      className="flex min-w-0 flex-col"
      contentClassName="flex flex-1 flex-col gap-2"
    >
      <p className="text-caption text-muted-foreground">{t('dashboard.usage.description')}</p>
      <div
        role="group"
        aria-label={t('dashboard.usage.chart')}
        className="flex flex-1 flex-col gap-2.5 sm:min-h-40 sm:flex-row sm:gap-1 sm:pt-10 xl:min-h-[clamp(10rem,calc(100dvh-45rem),16rem)]"
      >
        {days.map((day) => {
          const label = formatDayMonth(`${day.date}T00:00:00+07:00`, language);
          const fullDate = formatDayMonthYear(`${day.date}T00:00:00+07:00`, language);
          const duration = usageDuration(day.usageSeconds, durationLabels);
          const description = t(day.camerasUsed === 1 ? 'dashboard.usage.barOne' : 'dashboard.usage.bar', { date: fullDate, duration, cameras: day.camerasUsed });
          const percent = max > 0 ? (day.usageSeconds / max) * 100 : 0;
          const style: CSSProperties & { '--usage': string } = { '--usage': `${percent}%` };
          return (
            <div
              key={day.date}
              role="img"
              aria-label={description}
              title={description}
              style={style}
              className="grid min-w-0 grid-cols-[3rem_minmax(0,1fr)_6rem] items-center gap-2 text-caption tabular-nums sm:flex sm:flex-1 sm:flex-col sm:gap-1.5"
            >
              <span aria-hidden="true" className="text-muted-foreground sm:order-last">{label}</span>
              <div className="contents sm:relative sm:flex sm:w-full sm:flex-1 sm:items-end sm:justify-center sm:border-b sm:border-border">
                <div className="h-2 rounded-sm bg-muted sm:contents">
                  <div className="h-full w-[var(--usage)] rounded-sm bg-chart-1 sm:h-[var(--usage)] sm:w-2/3 sm:max-w-14 sm:rounded-b-none" />
                </div>
                <span aria-hidden="true" className="text-right font-medium leading-4 sm:absolute sm:bottom-[var(--usage)] sm:w-full sm:pb-1 sm:text-center">{duration}</span>
              </div>
            </div>
          );
        })}
      </div>
    </DataPanel>
  );
}
