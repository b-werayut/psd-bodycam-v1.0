import { CalendarDays, ChartNoAxesColumn, Clock3, Repeat2 } from 'lucide-react';

import { useLanguage } from '@/i18n/useLanguage';
import { formatDayMonth } from '@/lib/time';
import type { DashboardOverview } from '../dashboard.api';
import { usageDuration, usageDurationLabels } from '../dashboardFormat';

export function UsageSummary({ usage }: { usage: DashboardOverview['usage'] }) {
  const { t, language } = useLanguage();
  const { days, totalSessions } = usage;
  const labels = usageDurationLabels(t);
  const seconds = days.reduce((sum, day) => sum + day.usageSeconds, 0);
  const peak = days.reduce<(typeof days)[number] | undefined>(
    (best, day) => day.usageSeconds >= (best?.usageSeconds ?? 0) ? day : best,
    undefined,
  );
  const metrics = [
    {
      label: t('dashboard.summary.total'),
      value: days.length ? usageDuration(seconds, labels) : '—',
      icon: Clock3,
    },
    {
      label: t('dashboard.summary.average'),
      value: days.length ? usageDuration(seconds / days.length, labels) : '—',
      icon: ChartNoAxesColumn,
    },
    {
      label: t('dashboard.summary.peak'),
      value: peak && peak.usageSeconds > 0
        ? `${formatDayMonth(`${peak.date}T00:00:00+07:00`, language)} · ${usageDuration(peak.usageSeconds, labels)}`
        : '—',
      icon: CalendarDays,
    },
    {
      label: t('dashboard.summary.sessions'),
      value: totalSessions === undefined ? '—' : t(
        totalSessions === 1 ? 'dashboard.summary.oneSession' : 'dashboard.summary.sessionCount',
        { count: totalSessions.toLocaleString(language) },
      ),
      icon: Repeat2,
    },
  ];

  return (
    <dl
      aria-label={t('dashboard.summary.title')}
      className="grid grid-cols-2 gap-y-4 rounded-xl border border-border bg-card py-3.5 md:grid-cols-4"
    >
      {metrics.map(({ label, value, icon: Icon }) => (
        <div key={label} className="min-w-0 border-border px-3 even:border-l sm:px-4 md:border-l md:first:border-l-0 xl:px-6">
          <dt className="flex items-center gap-2 text-caption font-medium text-muted-foreground xl:text-control">
            <Icon aria-hidden="true" className="size-4 shrink-0 text-chart-1" strokeWidth={1.75} />
            {label}
          </dt>
          <dd className="mt-1 text-control font-semibold tabular-nums text-ink sm:pl-6 sm:text-subheading">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
