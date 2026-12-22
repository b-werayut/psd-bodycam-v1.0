import { Camera, CircleHelp, Radio, Wifi, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';

import { MetricSummary } from '@/components/command-center';
import { useLanguage } from '@/i18n/useLanguage';
import type { DashboardOverview } from '../dashboard.api';

type Tone = 'neutral' | 'success' | 'destructive' | 'warning' | 'info';

export function CameraStatusSummary({
  cameras,
  inUse,
}: {
  cameras: DashboardOverview['cameras'];
  inUse: number;
}) {
  const { t } = useLanguage();
  const items: { key: string; label: string; value: number; icon: ReactNode; tone: Tone }[] = [
    { key: 'total', label: t('dashboard.metric.total'), value: cameras.total, icon: <Camera aria-hidden="true" />, tone: 'neutral' },
    { key: 'online', label: t('dashboard.metric.online'), value: cameras.online, icon: <Wifi aria-hidden="true" />, tone: 'success' },
    { key: 'offline', label: t('dashboard.metric.offline'), value: cameras.offline, icon: <WifiOff aria-hidden="true" />, tone: 'destructive' },
    { key: 'unknown', label: t('dashboard.metric.unknown'), value: cameras.unknown, icon: <CircleHelp aria-hidden="true" />, tone: 'warning' },
    { key: 'inUse', label: t('dashboard.metric.inUse'), value: inUse, icon: <Radio aria-hidden="true" />, tone: 'info' },
  ];

  return (
    <section
      aria-label={t('dashboard.metrics')}
      className="grid grid-cols-2 overflow-hidden rounded-xl border border-border bg-card md:grid-cols-5 md:py-3"
    >
      {items.map((item) => (
        <MetricSummary
          key={item.key}
          emphasis
          label={item.label}
          value={item.value}
          icon={item.icon}
          tone={item.tone}
          className="rounded-none border-0 px-3 py-2 max-md:first:col-span-2 max-md:[&:not(:first-child)]:border-t max-md:odd:border-l max-md:first:border-l-0 sm:gap-2 sm:px-3 md:border-l md:py-0.5 md:first:border-l-0 xl:gap-3 xl:px-6"
        />
      ))}
    </section>
  );
}
