import { Link } from 'react-router-dom';

import { useLanguage } from '@/i18n/useLanguage';
import { usePermission } from '@/lib/usePermission';
import { cn } from '@/lib/utils';
import { VIEW_PARAM, type TrackingView } from '../trackingView';

export function TrackingViewSwitch({ current }: { current: TrackingView }) {
  const { t } = useLanguage();
  const canSwitch = usePermission(['tracking:view', 'tracking:history']);
  if (!canSwitch) return null;

  const items = [
    { key: 'live', label: t('tracking.view.live') },
    { key: 'history', label: t('tracking.view.history') },
  ] as const;

  return (
    <nav aria-label={t('tracking.view.label')} data-slot="tracking-view-switch"
      className="grid grid-cols-2 rounded-lg bg-muted p-0.5">
      {items.map((item) => (
        <Link viewTransition
          key={item.key}
          to={`/tracking?${VIEW_PARAM}=${item.key}`}
          aria-current={current === item.key ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-11 items-center justify-center rounded-md px-2 text-control font-medium transition-colors motion-reduce:transition-none [@media(pointer:fine)]:min-h-8',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            current === item.key ? 'bg-card text-ink shadow-sm dark:bg-surface-pressed' : 'text-muted-foreground hover:text-ink',
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
