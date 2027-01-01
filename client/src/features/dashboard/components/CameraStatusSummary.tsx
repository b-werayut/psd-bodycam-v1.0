import { Camera, CircleHelp, Radio, Wifi, WifiOff, type LucideIcon } from 'lucide-react';

import { MetricStrip, MetricSummary, type MetricTone } from '@/components/command-center';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import type { DashboardOverview } from '../dashboard.api';

type MetricKey = keyof DashboardOverview['cameras'] | 'inUse';

const METRICS: readonly { key: MetricKey; label: TranslationKey; icon: LucideIcon; tone: MetricTone }[] = [
  { key: 'total', label: 'dashboard.metric.total', icon: Camera, tone: 'neutral' },
  { key: 'online', label: 'dashboard.metric.online', icon: Wifi, tone: 'success' },
  { key: 'offline', label: 'dashboard.metric.offline', icon: WifiOff, tone: 'destructive' },
  { key: 'unknown', label: 'dashboard.metric.unknown', icon: CircleHelp, tone: 'warning' },
  { key: 'inUse', label: 'dashboard.metric.inUse', icon: Radio, tone: 'info' },
];

export function CameraStatusSummary({
  cameras,
  inUse,
}: {
  cameras: DashboardOverview['cameras'];
  inUse: number;
}) {
  const { t } = useLanguage();
  const values: Record<MetricKey, number> = { ...cameras, inUse };

  return (
    <MetricStrip label={t('dashboard.metrics')} className="md:grid-cols-5 max-md:[&>:first-child]:col-span-2">
      {METRICS.map(({ key, label, icon: Icon, tone }) => (
        <MetricSummary
          key={key}
          label={t(label)}
          value={values[key]}
          icon={<Icon aria-hidden="true" />}
          tone={values[key] > 0 ? tone : 'neutral'}
        />
      ))}
    </MetricStrip>
  );
}
