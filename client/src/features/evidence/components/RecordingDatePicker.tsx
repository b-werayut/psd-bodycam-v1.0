import { Close as PopoverClose } from '@radix-ui/react-popover';
import { format, parseISO } from 'date-fns';
import { CalendarDays, ChevronDown } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DateRange } from 'react-day-picker';

import { Button } from '@/components/ui/button';
import { calendarPanelWidth } from '@/components/ui/calendar';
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
          className="w-full min-w-0 justify-start border-input px-3 py-1 font-normal">
          <CalendarDays aria-hidden="true" className="size-4 text-muted-foreground" />
          <span className={cn('min-w-0 flex-1 truncate text-left text-control tabular-nums [@media(pointer:coarse)]:text-field', !value && 'text-muted-foreground')}>{label}</span>
          <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent role="dialog" aria-label={t('evidence.day')} align="start"
        className={cn(calendarPanelWidth, 'flex flex-col sm:w-[27.5rem] sm:[@media(pointer:coarse)]:w-[31rem] md:w-[45rem] md:[@media(pointer:coarse)]:w-[52rem]')}>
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
    <>
      <div className="grid min-h-32 overflow-y-auto overscroll-contain sm:grid-cols-[10rem_minmax(0,1fr)]">
        <aside aria-label={t('evidence.day.presets')}
          className="grid shrink-0 grid-cols-4 gap-1 border-b border-border bg-muted/30 p-2 sm:flex sm:w-40 sm:flex-col sm:border-b-0 sm:border-r">
          {presets.map(({ days, label }) => {
            const presetStart = shiftDay(today, -(days - 1));
            return (
              <Button key={days} type="button" variant="ghost" aria-pressed={fromDay === presetStart && toDay === today}
                className="w-full justify-start px-3 font-medium max-sm:justify-center max-sm:whitespace-normal max-sm:px-0.5 max-sm:text-caption aria-[pressed=true]:bg-accent aria-[pressed=true]:font-semibold aria-[pressed=true]:text-ink aria-[pressed=true]:ring-0"
                onClick={() => setDates({ from: parseISO(presetStart), to: lastDay })}>{label}</Button>
            );
          })}
        </aside>
        <TremorCalendar mode="range" numberOfMonths={wide ? 2 : 1} selected={dates} defaultMonth={wide ? firstDay : lastDay}
          showOutsideDays={!wide}
          startMonth={firstDay} endMonth={lastDay} disabled={[{ before: firstDay }, { after: lastDay }]} excludeDisabled
          onSelect={(next, clicked) => {
            setDates(!dates?.from || dates.to ? { from: clicked, to: undefined } : next);
          }} />
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border bg-muted/30 p-3">
        <p aria-live="polite" className="min-w-0 grow text-caption tabular-nums">
          {selection ? rangeLabel(selection, language) : t('evidence.day.chooseRange')}
        </p>
        <div className="flex shrink-0 gap-2 max-sm:w-full max-sm:[&>button]:flex-1">
          <PopoverClose asChild>
            <Button type="button" variant="outline">{t('common.cancel')}</Button>
          </PopoverClose>
          <Button type="button" disabled={!applicable}
            onClick={applicable ? () => onApply(applicable) : undefined}>{t('common.dateTime.apply')}</Button>
        </div>
      </div>
    </>
  );
}
