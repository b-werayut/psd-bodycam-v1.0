import { Link } from 'react-router-dom';

import { DataPanel } from '@/components/command-center';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { usePermission } from '@/lib/usePermission';
import type { DashboardOverview } from '../dashboard.api';

const ITEMS: readonly { field: keyof DashboardOverview['workOrders']; label: TranslationKey; href?: string }[] = [
  { field: 'planned', label: 'dashboard.workOrders.planned' },
  { field: 'open', label: 'dashboard.workOrders.open', href: '/work-orders?status=1' },
  { field: 'closedToday', label: 'dashboard.workOrders.closedToday' },
  { field: 'cancelledToday', label: 'dashboard.workOrders.cancelledToday' },
];

export function WorkOrdersTodayPanel({ workOrders }: { workOrders: DashboardOverview['workOrders'] }) {
  const { t } = useLanguage();
  const canRead = usePermission('work-orders:read');

  return (
    <DataPanel title={t('dashboard.workOrders.title')}>
      <ul className="grid grid-cols-2 gap-3">
        {ITEMS.map((item) => {
          const content = (
            <>
              <span className="text-caption font-medium text-muted-foreground">{t(item.label)}</span>
              <span className="text-heading font-semibold tabular-nums">{workOrders[item.field]}</span>
            </>
          );
          return (
            <li key={item.field}>
              {canRead && item.href ? (
                <Link
                  to={item.href}
                  className="flex min-h-16 flex-col justify-center gap-1 rounded-lg border border-border px-4 py-3 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {content}
                </Link>
              ) : (
                <div className="flex min-h-16 flex-col justify-center gap-1 rounded-lg border border-border px-4 py-3">
                  {content}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </DataPanel>
  );
}
