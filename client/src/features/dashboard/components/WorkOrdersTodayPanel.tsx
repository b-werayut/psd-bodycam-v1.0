import { DataPanel, StatusDot, type StatusTone } from '@/components/command-center';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import type { DashboardOverview } from '../dashboard.api';

const ITEMS: readonly { field: keyof DashboardOverview['workOrders']; label: TranslationKey; tone: StatusTone }[] = [
  { field: 'planned', label: 'dashboard.workOrders.planned', tone: 'info' },
  { field: 'open', label: 'dashboard.workOrders.open', tone: 'success' },
  { field: 'closedToday', label: 'dashboard.workOrders.closedToday', tone: 'neutral' },
  { field: 'cancelledToday', label: 'dashboard.workOrders.cancelledToday', tone: 'destructive' },
];

export function WorkOrdersTodayPanel({ workOrders }: { workOrders: DashboardOverview['workOrders'] }) {
  const { t } = useLanguage();

  return (
    <DataPanel
      title={t('dashboard.workOrders.title')}
      className="flex flex-col"
      contentClassName="flex flex-1 flex-col pb-1"
    >
      <ul className="flex flex-1 flex-col divide-y divide-border border-t border-border">
        {ITEMS.map((item) => (
          <li key={item.field} className="flex min-h-12 flex-1 items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2.5 text-control">
              <StatusDot tone={item.tone} />
              {t(item.label)}
            </span>
            <span className="text-subheading font-semibold tabular-nums text-ink">{workOrders[item.field]}</span>
          </li>
        ))}
      </ul>
    </DataPanel>
  );
}
