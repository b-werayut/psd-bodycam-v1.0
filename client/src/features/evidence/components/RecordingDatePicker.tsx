import { format, parseISO } from 'date-fns';
import { CalendarDays } from 'lucide-react';
import { useState } from 'react';
import type { DateRange } from 'react-day-picker';
import { enUS, th } from 'react-day-picker/locale';

import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useLanguage } from '@/i18n/useLanguage';
import { formatDateTime, formatDayMonth, formatDayMonthYear, formatTime } from '@/lib/time';
import { bangkokLocalInput, fromBangkokLocalInput, selectableDays, validateRecordingSearchRange, type EvidenceRange } from '../evidenceRange';

export function RecordingDatePicker({ value, now, onChange }: {
  value: EvidenceRange;
  now: Date;
  onChange: (range: EvidenceRange) => void;
}) {
  const { t, language } = useLanguage();
  const [open, setOpen] = useState(false);
  const label = `${formatDateTime(value.from, language)} – ${formatDateTime(value.to, language)}`;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id="evidence-day" type="button" variant="outline" aria-label={t('evidence.day')}
          title={label} className="h-11 w-full min-w-0 justify-start py-1 font-normal">
          <CalendarDays data-icon="inline-start" aria-hidden="true" />
          <span className="flex min-w-0 flex-col text-left text-caption leading-4 tabular-nums">
            <span className="truncate">{formatDayMonth(value.from, language)} {formatTime(value.from, language)}</span>
            <span className="truncate">{t('evidence.search.until')} {formatDayMonth(value.to, language)} {formatTime(value.to, language)}</span>
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent role="dialog" aria-label={t('evidence.day')} align="end" className="w-auto p-0">
        <RecordingRangeForm value={value} now={now} onCancel={() => setOpen(false)}
          onApply={(range) => { onChange(range); setOpen(false); }} />
      </PopoverContent>
    </Popover>
  );
}

function RecordingRangeForm({ value, now, onApply, onCancel }: {
  value: EvidenceRange;
  now: Date;
  onApply: (range: EvidenceRange) => void;
  onCancel: () => void;
}) {
  const { t, language } = useLanguage();
  const fromLocal = bangkokLocalInput(value.from);
  const toLocal = bangkokLocalInput(value.to);
  const [dates, setDates] = useState<DateRange | undefined>(() => ({
    from: parseISO(fromLocal.slice(0, 10)), to: parseISO(toLocal.slice(0, 10)),
  }));
  const [fromTime, setFromTime] = useState(fromLocal.slice(11));
  const [toTime, setToTime] = useState(toLocal.slice(11));
  const days = selectableDays(now);
  const latest = parseISO(days[0]!);
  const earliest = parseISO(days[days.length - 1]!);
  const range = {
    from: dates?.from && fromTime ? fromBangkokLocalInput(`${format(dates.from, 'yyyy-MM-dd')}T${fromTime}`) : '',
    to: dates?.to && toTime ? fromBangkokLocalInput(`${format(dates.to, 'yyyy-MM-dd')}T${toTime}`) : '',
  };
  const error = validateRecordingSearchRange(range, now);
  const dateLabel = (date: Date | undefined) => date
    ? formatDayMonthYear(new Date(`${format(date, 'yyyy-MM-dd')}T12:00:00+07:00`), language)
    : t('evidence.search.pickEnd');

  return (
    <form onSubmit={(event) => { event.preventDefault(); if (!error) onApply(range); }}>
      <Calendar mode="range" selected={dates} defaultMonth={dates?.from}
        className="[--cell-size:2.25rem] sm:[--cell-size:2.5rem]"
        today={latest} startMonth={earliest} endMonth={latest}
        disabled={[{ before: earliest }, { after: latest }]}
        locale={language === 'th' ? th : enUS} autoFocus
        formatters={{ formatCaption: (month) => new Intl.DateTimeFormat(language === 'th' ? 'th-TH' : 'en-US', { month: 'long', year: 'numeric' }).format(month) }}
        onSelect={(next, trigger) => setDates(!dates?.from || dates.to ? { from: trigger, to: undefined } : next)} />
      <div className="flex flex-col gap-3 border-t border-border p-3">
        <FieldGroup className="gap-3">
          <Field orientation="horizontal" className="grid min-w-0 grid-cols-[minmax(0,1fr)_9rem]">
            <div className="flex min-w-0 flex-col gap-1">
              <FieldLabel htmlFor="evidence-search-from-time">{t('evidence.search.fromTime')}</FieldLabel>
              <p className="text-caption text-muted-foreground">{dateLabel(dates?.from)}</p>
            </div>
            <Input id="evidence-search-from-time" type="time" step={1} value={fromTime}
              onChange={(event) => setFromTime(event.target.value)} className="min-w-0 px-2 tabular-nums"
              aria-invalid={!!error && !!dates?.to} aria-describedby="evidence-search-hint" />
          </Field>
          <Field orientation="horizontal" className="grid min-w-0 grid-cols-[minmax(0,1fr)_9rem]">
            <div className="flex min-w-0 flex-col gap-1">
              <FieldLabel htmlFor="evidence-search-to-time">{t('evidence.search.toTime')}</FieldLabel>
              <p className="text-caption text-muted-foreground">{dateLabel(dates?.to)}</p>
            </div>
            <Input id="evidence-search-to-time" type="time" step={1} value={toTime}
              onChange={(event) => setToTime(event.target.value)} className="min-w-0 px-2 tabular-nums"
              aria-invalid={!!error && !!dates?.to} aria-describedby="evidence-search-hint" />
          </Field>
        </FieldGroup>
        <p id="evidence-search-hint" className="text-caption text-muted-foreground">
          {t('evidence.day.hint')}
        </p>
        {error && error !== 'evidence.errorRangeRequired' ? (
          <p role="alert" className="text-caption text-destructive">{t(error)}</p>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>{t('common.cancel')}</Button>
          <Button type="submit" disabled={!!error}>{t('evidence.search.apply')}</Button>
        </div>
      </div>
    </form>
  );
}
