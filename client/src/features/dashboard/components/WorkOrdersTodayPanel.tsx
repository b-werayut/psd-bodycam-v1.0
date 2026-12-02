import { DataPanel } from '@/components/command-center';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import type { DashboardOverview } from '../dashboard.api';

const ITEMS: readonly { field: keyof DashboardOverview['workOrders']; label: TranslationKey }[] = [
  { field: 'planned', label: 'dashboard.workOrders.planned' },
  { field: 'open', label: 'dashboard.workOrders.open' },
  { field: 'closedToday', label: 'dashboard.workOrders.closedToday' },
  { field: 'cancelledToday', label: 'dashboard.workOrders.cancelledToday' },
];

export function WorkOrdersTodayPanel({ workOrders }: { workOrders: DashboardOverview['workOrders'] }) {
  const { t } = useLanguage();

  return (
    <DataPanel title={t('dashboard.workOrders.title')}>
      <ul className="grid grid-cols-2 gap-3">
        {ITEMS.map((item) => (
          <li key={item.field} className="flex min-h-16 flex-col justify-center gap-1 rounded-lg border border-border px-4 py-3">
            <span className="text-caption font-medium text-muted-foreground">{t(item.label)}</span>
            <span className="text-heading font-semibold tabular-nums">{workOrders[item.field]}</span>
          </li>
        ))}
      </ul>
    </DataPanel>
  );
}
