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
    },
    {
      label: t('dashboard.summary.average'),
      value: days.length ? usageDuration(seconds / days.length, labels) : '—',
    },
    {
      label: t('dashboard.summary.peak'),
      value: peak && peak.usageSeconds > 0
        ? `${formatDayMonth(`${peak.date}T00:00:00+07:00`, language)} · ${usageDuration(peak.usageSeconds, labels)}`
        : '—',
    },
    {
      label: t('dashboard.summary.sessions'),
      value: totalSessions === undefined ? '—' : t(
        totalSessions === 1 ? 'dashboard.summary.oneSession' : 'dashboard.summary.sessionCount',
        { count: totalSessions.toLocaleString(language) },
      ),
    },
  ];

  return (
    <dl aria-label={t('dashboard.summary.title')} className="grid grid-cols-2 gap-x-6 gap-y-3 xl:flex xl:flex-wrap xl:gap-x-10">
      {metrics.map(({ label, value }) => (
        <div key={label} className="min-w-0">
          <dt className="text-caption text-muted-foreground">{label}</dt>
          <dd className="text-control font-semibold tabular-nums text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
