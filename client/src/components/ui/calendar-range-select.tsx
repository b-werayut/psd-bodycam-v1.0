import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { CalendarDays, X } from 'lucide-react';
import type { DateRange, Matcher } from 'react-day-picker';
import { enUS, th } from 'react-day-picker/locale';

import { Button } from '@/components/ui/button';
import { Calendar, calendarPanelWidth } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

type DateRangeStrings = {
  dateFrom: string;
  dateTo: string;
};

export function dateRangeFromStrings(dateFrom: string, dateTo: string): DateRange | undefined {
  if (!dateFrom && !dateTo) return undefined;
  return {
    from: dateFrom ? parseISO(dateFrom) : undefined,
    to: dateTo ? parseISO(dateTo) : undefined,
  };
}

export function dateRangeToStrings(range: DateRange | undefined): DateRangeStrings {
  return {
    dateFrom: range?.from ? format(range.from, 'yyyy-MM-dd') : '',
    dateTo: range?.to ? format(range.to, 'yyyy-MM-dd') : '',
  };
}

type DateRangePickerProps = {
  value?: DateRange | undefined;
  onChange: (range: DateRange | undefined) => void;
  language: 'th' | 'en';
  ariaLabel: string;
  placeholder: string;
  selectEndLabel: string;
  clearLabel: string;
  className?: string;
  minDate?: Date;
  maxDate?: Date;
};

export function DateRangePicker({
  value,
  onChange,
  language,
  ariaLabel,
  placeholder,
  selectEndLabel,
  clearLabel,
  className,
  minDate,
  maxDate,
}: DateRangePickerProps) {
  const [open, setOpen] = useState(false);
  const locale = language === 'th' ? th : enUS;
  const outOfRange: Matcher[] = [
    ...(minDate ? [{ before: minDate }] : []),
    ...(maxDate ? [{ after: maxDate }] : []),
  ];
  const dateFormatter = new Intl.DateTimeFormat(language === 'th' ? 'th-TH' : 'en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const label = value?.from
    ? `${dateFormatter.format(value.from)} – ${value.to ? dateFormatter.format(value.to) : selectEndLabel}`
    : placeholder;
  const defaultMonth = value?.from ?? value?.to;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label={ariaLabel}
          title={label}
          className={cn(
            'group w-full justify-start border-input text-left text-control font-normal tabular-nums [@media(pointer:coarse)]:text-field sm:w-auto sm:min-w-64',
            className,
          )}
        >
          <CalendarDays data-icon="inline-start" aria-hidden="true" className="text-muted-foreground" />
          <span className={cn('min-w-0 truncate', !value?.from && 'text-placeholder group-hover:text-muted-foreground')}>{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        role="dialog"
        aria-label={ariaLabel}
        align="start"
        className={cn(calendarPanelWidth, 'scroll-pb-16')}
      >
        <Calendar
          mode="range"
          {...(defaultMonth ? { defaultMonth } : {})}
          selected={value}
          onSelect={(nextRange, triggerDate) => {
            if (!value?.from || value.to) {
              onChange({ from: triggerDate, to: undefined });
              return;
            }
            onChange(nextRange);
            setOpen(false);
          }}
          locale={locale}
          numberOfMonths={1}
          disabled={outOfRange}
          {...(minDate ? { startMonth: minDate } : {})}
          {...(maxDate ? { endMonth: maxDate } : {})}
          autoFocus
        />
        {value?.from || value?.to ? (
          <div className="sticky bottom-0 z-10 flex justify-end border-t border-border bg-popover p-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(undefined)}>
              <X data-icon="inline-start" aria-hidden="true" />
              {clearLabel}
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
