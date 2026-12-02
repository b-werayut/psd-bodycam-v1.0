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
    <section aria-label={t('dashboard.metrics')} className="grid grid-cols-2 gap-3 md:grid-cols-5">
      {items.map((item) => (
        <div key={item.key} className="min-w-0">
          <MetricSummary
            label={item.label}
            value={item.value}
            icon={item.icon}
            tone={item.tone}
          />
        </div>
      ))}
    </section>
  );
}
