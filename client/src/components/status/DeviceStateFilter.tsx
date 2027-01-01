import { z } from 'zod';

import { StatusDot, type StatusTone } from '@/components/command-center';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';

const filterSchema = z.enum(['all', 'online', 'offline', 'unknown']);
export type DeviceStateFilterValue = z.infer<typeof filterSchema>;
export type DeviceStateCounts = Readonly<Record<DeviceStateFilterValue, number>>;

const FILTERS: ReadonlyArray<{ state: DeviceStateFilterValue; labelKey: TranslationKey; tone?: StatusTone }> = [
  { state: 'all', labelKey: 'tracking.list.all' },
  { state: 'online', labelKey: 'tracking.state.online', tone: 'success' },
  { state: 'offline', labelKey: 'tracking.state.offline', tone: 'destructive' },
  { state: 'unknown', labelKey: 'tracking.filter.unknown', tone: 'neutral' },
];

export function DeviceStateFilter({ value, onValueChange, counts, disabled = false }: {
  value: DeviceStateFilterValue;
  onValueChange: (value: DeviceStateFilterValue) => void;
  counts?: DeviceStateCounts | null;
  disabled?: boolean;
}) {
  const { t } = useLanguage();
  return (
    <Tabs value={value} onValueChange={(next) => onValueChange(filterSchema.parse(next))}>
      <TabsList aria-label={t('tracking.list.status')} className="grid w-full grid-cols-4">
        {FILTERS.map(({ state, labelKey, tone }) => counts === undefined ? (
          <TabsTrigger key={state} value={state} disabled={disabled} className="min-w-0 px-1 text-caption">
            {t(labelKey)}
          </TabsTrigger>
        ) : (
          <TabsTrigger key={state} value={state} disabled={disabled} className="min-w-0 flex-col gap-0 px-0.5 py-1.5 text-caption">
            <span className="flex max-w-full items-center gap-1">
              {tone ? <StatusDot tone={tone} /> : null}
              <span className="truncate">{t(labelKey)}</span>
            </span>{' '}
            <span className="text-subheading font-semibold tabular-nums text-ink">{counts ? counts[state] : '—'}</span>
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
