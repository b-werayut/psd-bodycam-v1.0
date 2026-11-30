import { format, parseISO } from 'date-fns';
import { CalendarDays } from 'lucide-react';
import { useState } from 'react';
import type { DateRange } from 'react-day-picker';
import { enUS, th } from 'react-day-picker/locale';

import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useLanguage } from '@/i18n/useLanguage';
import { formatDayMonthYear } from '@/lib/time';
import { selectableDays, type RecordingDateRange } from '../evidenceRange';

export function RecordingDatePicker({ value, now, onChange }: {
  value: RecordingDateRange;
  now: Date;
  onChange: (range: RecordingDateRange) => void;
}) {
  const { t, language } = useLanguage();
  const [open, setOpen] = useState(false);
  const label = (day: string) => formatDayMonthYear(`${day}T12:00:00+07:00`, language);
  const multiple = value.fromDay !== value.toDay;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id="evidence-day" type="button" variant="outline" aria-label={t('evidence.day')}
          title={multiple ? `${label(value.fromDay)} – ${label(value.toDay)}` : label(value.fromDay)}
          className="h-11 w-full min-w-0 justify-start py-1 font-normal">
          <CalendarDays data-icon="inline-start" aria-hidden="true" />
          <span className="flex min-w-0 flex-col text-left text-caption leading-4 tabular-nums">
            <span className="truncate">{label(value.fromDay)}</span>
            {multiple ? <span className="truncate">– {label(value.toDay)}</span> : null}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent role="dialog" aria-label={t('evidence.day')} align="end" className="w-auto p-0">
        <RecordingDateRangeForm value={value} now={now} onCancel={() => setOpen(false)}
          onApply={(range) => { onChange(range); setOpen(false); }} />
      </PopoverContent>
    </Popover>
  );
}

function RecordingDateRangeForm({ value, now, onApply, onCancel }: {
  value: RecordingDateRange;
  now: Date;
  onApply: (range: RecordingDateRange) => void;
  onCancel: () => void;
}) {
  const { t, language } = useLanguage();
  const [dates, setDates] = useState<DateRange | undefined>({ from: parseISO(value.fromDay), to: parseISO(value.toDay) });
  const days = selectableDays(now);
  const latest = parseISO(days[0]!);
  const earliest = parseISO(days[days.length - 1]!);
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      if (dates?.from) onApply({ fromDay: format(dates.from, 'yyyy-MM-dd'), toDay: format(dates.to ?? dates.from, 'yyyy-MM-dd') });
    }}>
      <Calendar mode="range" selected={dates} defaultMonth={dates?.from} max={29}
        className="[--cell-size:2.25rem] sm:[--cell-size:2.5rem]"
        today={latest} startMonth={earliest} endMonth={latest} excludeDisabled
        disabled={[{ before: earliest }, { after: latest }]}
        locale={language === 'th' ? th : enUS} autoFocus
        formatters={{ formatCaption: (month) => new Intl.DateTimeFormat(language === 'th' ? 'th-TH' : 'en-US', { month: 'long', year: 'numeric' }).format(month) }}
        onSelect={(next, trigger) => setDates(!dates?.from || dates.to ? { from: trigger, to: undefined } : next)} />
      <div className="flex flex-col gap-3 border-t border-border p-3">
        <p className="max-w-64 text-caption text-muted-foreground">{t('evidence.day.hint')}</p>
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>{t('common.cancel')}</Button>
          <Button type="submit" disabled={!dates?.from}>{t('evidence.day.apply')}</Button>
        </div>
      </div>
    </form>
  );
}
