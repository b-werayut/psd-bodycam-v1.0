import { DataPanel, StatusBadge, type StatusTone } from '@/components/command-center';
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
      contentClassName="flex flex-1 p-3 md:min-h-44 md:[container-type:size] xl:min-h-40 xl:p-4"
    >
      <ul className="grid flex-1 grid-cols-2 grid-rows-2 gap-2.5 xl:gap-3 [@container(min-height:15rem)]:grid-cols-1 [@container(min-height:15rem)]:grid-rows-4">
        {ITEMS.map((item) => (
          <li
            key={item.field}
            className="flex min-w-0 flex-col justify-between gap-1 rounded-lg bg-muted/65 px-2 py-2 sm:px-3 xl:flex-row xl:flex-wrap xl:items-center [@container(min-height:15rem)]:flex-row [@container(min-height:15rem)]:items-center"
          >
            <StatusBadge tone={item.tone} className="whitespace-normal text-foreground xl:text-control">{t(item.label)}</StatusBadge>
            <span className="text-heading font-semibold tabular-nums text-ink">{workOrders[item.field]}</span>
          </li>
        ))}
      </ul>
    </DataPanel>
  );
}
