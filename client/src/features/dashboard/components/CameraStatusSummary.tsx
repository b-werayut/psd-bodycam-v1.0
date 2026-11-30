import { Camera, CircleHelp, Radio, Wifi, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { MetricSummary } from '@/components/command-center';
import { useLanguage } from '@/i18n/useLanguage';
import { usePermission } from '@/lib/usePermission';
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
  const canTrack = usePermission('tracking:view');

  const items: { key: string; label: string; value: number; icon: ReactNode; tone: Tone; linked: boolean }[] = [
    { key: 'total', label: t('dashboard.metric.total'), value: cameras.total, icon: <Camera aria-hidden="true" />, tone: 'neutral', linked: true },
    { key: 'online', label: t('dashboard.metric.online'), value: cameras.online, icon: <Wifi aria-hidden="true" />, tone: 'success', linked: true },
    { key: 'offline', label: t('dashboard.metric.offline'), value: cameras.offline, icon: <WifiOff aria-hidden="true" />, tone: 'destructive', linked: true },
    { key: 'unknown', label: t('dashboard.metric.unknown'), value: cameras.unknown, icon: <CircleHelp aria-hidden="true" />, tone: 'warning', linked: true },
    { key: 'inUse', label: t('dashboard.metric.inUse'), value: inUse, icon: <Radio aria-hidden="true" />, tone: 'info', linked: false },
  ];

  return (
    <section aria-label={t('dashboard.metrics')} className="grid grid-cols-2 gap-3 md:grid-cols-5">
      {items.map((item) => {
        const card = (
          <MetricSummary
            label={item.label}
            value={item.value}
            icon={item.icon}
            tone={item.tone}
            className={item.linked && canTrack ? 'transition-colors group-hover:bg-accent' : undefined}
          />
        );
        return item.linked && canTrack ? (
          <Link
            key={item.key}
            to="/tracking"
            aria-label={`${item.label} ${item.value}`}
            className="group block min-w-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {card}
          </Link>
        ) : (
          <div key={item.key} className="min-w-0">{card}</div>
        );
      })}
    </section>
  );
}
