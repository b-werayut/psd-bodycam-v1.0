import { CircleHelp, Wifi, WifiOff } from 'lucide-react';

import { StatusBadge, type StatusTint } from '@/components/command-center';
import { useLanguage } from '@/i18n/useLanguage';
import { deviceStateTone, type DeviceDisplayState } from './deviceStateTone';

const PRESENTATION = {
  online: { label: 'tracking.state.online', icon: Wifi },
  offline: { label: 'tracking.state.offline', icon: WifiOff },
  unknown: { label: 'tracking.state.unknown', icon: CircleHelp },
} as const;

export function DeviceStateBadge({ state, tint, className }: {
  state: DeviceDisplayState;
  tint?: StatusTint;
  className?: string;
}) {
  const { t } = useLanguage();
  const { label, icon } = PRESENTATION[state];

  return (
    <StatusBadge tone={deviceStateTone(state)} icon={icon} tint={tint} data-connectivity={state} className={className}>
      {t(label)}
    </StatusBadge>
  );
}
