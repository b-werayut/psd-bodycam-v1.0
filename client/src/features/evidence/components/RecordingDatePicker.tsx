import { Close as PopoverClose } from '@radix-ui/react-popover';
import { format, parseISO } from 'date-fns';
import { CalendarDays, ChevronDown } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DateRange } from 'react-day-picker';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { TremorCalendar } from '@/components/ui/tremor-calendar';
import { bangkokDateOf, shiftDay } from '@/features/tracking-history/historyRange';
import type { Language } from '@/i18n/types';
import { useLanguage } from '@/i18n/useLanguage';
import { formatDayMonthYear } from '@/lib/time';
import { cn } from '@/lib/utils';
import {
  isSelectableRecordingDateRange, RECORDING_MAX_DAYS_BACK, type RecordingDateRange,
} from '../evidenceRange';

function rangeLabel(range: RecordingDateRange, language: Language): string {
  const firstDay = formatDayMonthYear(range.fromDay, language);
  const lastDay = formatDayMonthYear(range.toDay, language);
  return firstDay === lastDay ? firstDay : `${firstDay} – ${lastDay}`;
}

export function RecordingDatePicker({ value, now, onChange, disabled = false }: {
  value: RecordingDateRange | null;
  now: Date;
  onChange(range: RecordingDateRange): void;
  disabled?: boolean;
}) {
  const { t, language } = useLanguage();
  const [open, setOpen] = useState(false);
  const label = value ? rangeLabel(value, language) : t('evidence.day.placeholder');
  return (
    <Popover open={open && !disabled} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id="evidence-day" type="button" variant="outline" disabled={disabled} aria-label={t('evidence.day')} title={label}
          className="h-11 w-full min-w-0 justify-start px-3 py-1 font-normal">
          <CalendarDays aria-hidden="true" className="size-4 text-muted-foreground" />
          <span className={cn('min-w-0 flex-1 truncate text-left text-control tabular-nums', !value && 'text-muted-foreground')}>{label}</span>
          <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent role="dialog" aria-label={t('evidence.day')} align="end" collisionPadding={8}
        className="flex w-auto flex-col overflow-hidden rounded-md p-0">
        <RecordingDateRangeForm key={value ? `${value.fromDay}|${value.toDay}` : ''} now={now}
          onApply={(range) => { onChange(range); setOpen(false); }} />
      </PopoverContent>
    </Popover>
  );
}

function RecordingDateRangeForm({ now, onApply }: { now: Date; onApply(range: RecordingDateRange): void }) {
  const { t, language } = useLanguage();
  const [dates, setDates] = useState<DateRange>();
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 768px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const update = () => setWide(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const today = bangkokDateOf(now);
  const oldestDay = shiftDay(today, -(RECORDING_MAX_DAYS_BACK - 1));
  const firstDay = parseISO(oldestDay);
  const lastDay = parseISO(today);
  const fromDay = dates?.from ? format(dates.from, 'yyyy-MM-dd') : '';
  const toDay = dates?.to ? format(dates.to, 'yyyy-MM-dd') : '';
  const selection = fromDay && toDay ? { fromDay, toDay } : null;
  const applicable = selection && isSelectableRecordingDateRange(selection, now) ? selection : null;
  const presets = [
    { days: 1, label: t('evidence.today') },
    { days: 3, label: t('evidence.day.last3') },
    { days: 7, label: t('evidence.day.last7') },
    { days: RECORDING_MAX_DAYS_BACK, label: t('evidence.day.last30') },
  ];

  return (
    <div className="flex min-h-0 flex-col md:flex-row">
      <aside aria-label={t('evidence.day.presets')}
        className="grid shrink-0 grid-cols-2 gap-1 border-b border-border p-2 md:flex md:w-40 md:flex-col md:border-b-0 md:border-r">
        {presets.map(({ days, label }) => {
          const presetStart = shiftDay(today, -(days - 1));
          return (
            <Button key={days} type="button" variant="ghost" aria-pressed={fromDay === presetStart && toDay === today}
              className="h-9 min-h-9 w-full justify-start rounded px-3 py-1 text-control font-normal aria-[pressed=true]:bg-muted aria-[pressed=true]:text-primary aria-[pressed=true]:ring-0"
              onClick={() => setDates({ from: parseISO(presetStart), to: lastDay })}>{label}</Button>
          );
        })}
      </aside>
      <div className="flex min-h-0 min-w-0 flex-col">
        <div className="min-h-0 min-w-0 overflow-y-auto overscroll-contain">
          <TremorCalendar mode="range" numberOfMonths={wide ? 2 : 1} selected={dates} defaultMonth={wide ? firstDay : lastDay}
            showOutsideDays={!wide}
            startMonth={firstDay} endMonth={lastDay} disabled={[{ before: firstDay }, { after: lastDay }]} excludeDisabled
            onSelect={(next, clicked) => {
              setDates(!dates?.from || dates.to ? { from: clicked, to: undefined } : next);
            }}
            className="p-0"
            classNames={{
              months: 'relative flex flex-col divide-y divide-border md:flex-row md:divide-x md:divide-y-0',
              month: 'w-[17.5rem] shrink-0 space-y-4 p-3',
              nav: 'absolute left-3 right-3 top-3 flex h-8 items-center justify-between',
            }} />
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-border p-3">
          <p aria-live="polite" className="min-w-0 grow text-caption tabular-nums">
            {selection ? rangeLabel(selection, language) : t('evidence.day.chooseRange')}
          </p>
          <div className="flex shrink-0 gap-2">
            <PopoverClose asChild>
              <Button type="button" variant="outline" className="h-8 min-h-8 rounded px-3 py-1 text-control font-normal">{t('common.cancel')}</Button>
            </PopoverClose>
            <Button type="button" disabled={!applicable} className="h-8 min-h-8 rounded px-3 py-1 text-control font-medium"
              onClick={applicable ? () => onApply(applicable) : undefined}>{t('common.dateTime.apply')}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
