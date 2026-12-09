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
      description={t('dashboard.usage.description')}
      className="flex min-w-0 flex-col"
      contentClassName="flex flex-1 flex-col"
    >
      <div role="group" aria-label={t('dashboard.usage.chart')} className="flex min-h-48 flex-1 items-end gap-2 sm:gap-3">
        {days.map((day) => {
          const label = formatDayMonth(`${day.date}T00:00:00+07:00`, language);
          const fullDate = formatDayMonthYear(`${day.date}T00:00:00+07:00`, language);
          const duration = usageDuration(day.usageSeconds, durationLabels);
          const description = t(day.camerasUsed === 1 ? 'dashboard.usage.barOne' : 'dashboard.usage.bar', { date: fullDate, duration, cameras: day.camerasUsed });
          const percent = max > 0 ? (day.usageSeconds / max) * 100 : 0;
          return (
            <div key={day.date} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
              <span aria-hidden="true" className="flex min-h-[2lh] items-end justify-center text-center text-caption tabular-nums text-muted-foreground">{duration}</span>
              <div className="flex w-full flex-1 items-end">
                <div
                  role="img"
                  aria-label={description}
                  title={description}
                  className="w-full rounded-t bg-chart-1"
                  style={{ height: `${percent}%`, minHeight: '2px' }}
                />
              </div>
              <span aria-hidden="true" className="text-caption text-muted-foreground">{label}</span>
            </div>
          );
        })}
      </div>
    </DataPanel>
  );
}
