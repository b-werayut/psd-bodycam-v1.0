// Adapted from Tremor Date Picker v2.0.0, licensed under Apache-2.0.
// https://github.com/tremorlabs/tremor/blob/main/src/components/DatePicker/DatePicker.tsx
// Modified for project tokens, react-day-picker v10, Bangkok wall times and selectable time segments.
import { Close as PopoverClose } from '@radix-ui/react-popover';
import { format, parseISO } from 'date-fns';
import { CalendarDays } from 'lucide-react';
import { useId, useState, type ComponentProps } from 'react';
import type { Language } from '@/i18n/types';
import { useLanguage } from '@/i18n/useLanguage';
import { LOCALE_TAG } from '@/lib/time';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { TremorCalendar } from './tremor-calendar';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { TimePicker, type TimePrecision } from './time-picker';

type DateTimePickerProps = Pick<ComponentProps<typeof Button>, 'id' | 'disabled' | 'aria-invalid' | 'aria-describedby'> & {
  label: string;
  value: string;
  onChange(value: string): void;
  min: string;
  max: string;
  precision?: TimePrecision;
};

function wallTimeLabel(value: string, language: Language, precision: TimePrecision): string {
  // Calendar dates represent the displayed day, independent of the browser's time zone.
  const date = new Intl.DateTimeFormat(LOCALE_TAG[language], { dateStyle: 'medium' }).format(parseISO(value.slice(0, 10)));
  return `${date} · ${value.slice(11, precision === 'second' ? 19 : 16)}`;
}

export function DateTimePicker({ label, value, min, max, onChange, precision = 'minute', ...triggerProps }: DateTimePickerProps) {
  const { t, language } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" aria-label={label} {...triggerProps}
          className="h-9 min-h-9 min-w-0 w-full justify-start rounded-md px-3 py-1 text-control font-normal tabular-nums aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20 [@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:min-h-10 [@media(pointer:coarse)]:text-field">
          <CalendarDays aria-hidden="true" className="size-4 text-muted-foreground" />
          <span className={cn('min-w-0 truncate', !value && 'text-placeholder')}>
            {value ? wallTimeLabel(value, language, precision) : t('common.dateTime.placeholder')}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent role="dialog" aria-label={label} align="start" collisionPadding={8} className="flex w-[17.5rem] flex-col overflow-hidden rounded-md p-0">
        <DateTimePickerPanel key={value} value={value} min={min} max={max} precision={precision} onChange={(next) => {
          onChange(next);
          setOpen(false);
        }} />
      </PopoverContent>
    </Popover>
  );
}

function DateTimePickerPanel({ value, min, max, onChange, precision }: Pick<DateTimePickerProps, 'value' | 'min' | 'max' | 'onChange'> & { precision: TimePrecision }) {
  const { t, language } = useLanguage();
  const id = useId();
  const valueLength = precision === 'second' ? 19 : 16;
  const [day, setDay] = useState(() => value ? parseISO(value.slice(0, 10)) : undefined);
  const [time, setTime] = useState(() => value ? value.slice(11, valueLength) : precision === 'second' ? '00:00:00' : '00:00');
  const firstDay = parseISO(min.slice(0, 10));
  const lastDay = parseISO(max.slice(0, 10));
  const date = day ? format(day, 'yyyy-MM-dd') : '';
  const draft = `${date}T${time}`;
  const minimum = min.slice(0, valueLength);
  const maximum = max.slice(0, valueLength);
  const selection = precision === 'second'
    ? [value, min, max].find((bound) => bound.slice(0, valueLength) === draft) ?? draft : draft;
  const outOfRange = !!day && (selection < (precision === 'second' ? min : minimum) || selection > (precision === 'second' ? max : maximum));
  const lowerTime = date === min.slice(0, 10) ? minimum.slice(11) : precision === 'second' ? '00:00:00' : '00:00';
  const upperTime = date === max.slice(0, 10) ? maximum.slice(11) : precision === 'second' ? '23:59:59' : '23:59';
  const errorId = `${id}-time-error`;

  return (
    <>
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        <TremorCalendar mode="single" selected={day} onSelect={setDay} defaultMonth={day ?? lastDay}
          startMonth={firstDay} endMonth={lastDay}
          disabled={[{ before: firstDay }, { after: lastDay }]} autoFocus />
      </div>
      <fieldset aria-label={t('common.dateTime.time')} className="shrink-0 border-t border-border p-3">
        <TimePicker value={time} onChange={setTime} disabled={!day} min={lowerTime} max={upperTime} precision={precision}
          invalid={outOfRange} errorId={outOfRange ? errorId : undefined} />
        {outOfRange ? (
          <p id={errorId} role="alert" className="mt-2 text-caption text-destructive">
            {t('common.dateTime.outOfRange', { from: wallTimeLabel(min, language, precision), to: wallTimeLabel(max, language, precision) })}
          </p>
        ) : null}
      </fieldset>
      <div className="grid shrink-0 grid-cols-2 gap-2 border-t border-border bg-popover p-3">
        <PopoverClose asChild><Button type="button" variant="outline" className="h-8 min-h-8 rounded py-1 text-control font-normal [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:min-h-9">{t('common.cancel')}</Button></PopoverClose>
        <Button type="button" disabled={!day || outOfRange} onClick={() => onChange(selection)}
          className="h-8 min-h-8 rounded py-1 text-control font-medium [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:min-h-9">
          {t('common.dateTime.apply')}
        </Button>
      </div>
    </>
  );
}

