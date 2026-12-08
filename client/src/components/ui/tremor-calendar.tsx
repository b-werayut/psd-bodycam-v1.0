// Adapted from Tremor Calendar v1.0.0 and Date Picker v2.0.0 (Apache-2.0).
// Modified for react-day-picker v10, project tokens, and localized captions.
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ComponentProps } from 'react';
import { DayButton, DayPicker } from 'react-day-picker';
import { enUS, th } from 'react-day-picker/locale';

import { useLanguage } from '@/i18n/useLanguage';
import { LOCALE_TAG } from '@/lib/time';
import { cn } from '@/lib/utils';

function TremorDayButton({ day, modifiers, children, className, ...props }: ComponentProps<typeof DayButton>) {
  return (
    <DayButton day={day} modifiers={modifiers} data-day={day.date.toLocaleDateString()} {...props}
      className={cn(className,
        modifiers.selected && 'bg-primary text-primary-foreground hover:bg-primary',
        modifiers.range_middle && 'rounded-none bg-muted text-foreground hover:bg-muted',
        modifiers.range_start && !modifiers.range_end && 'rounded-r-none',
        modifiers.range_end && !modifiers.range_start && 'rounded-l-none',
      )}>
      {children}
      {modifiers.today ? (
        <span aria-hidden="true" className={cn(
          'absolute bottom-1.5 left-1/2 h-0.5 w-4 -translate-x-1/2 rounded-sm bg-primary',
          modifiers.selected && !modifiers.range_middle && 'bg-primary-foreground',
          modifiers.disabled && 'bg-muted-foreground/50',
        )} />
      ) : null}
    </DayButton>
  );
}

export function TremorCalendar({ className, classNames, ...props }: ComponentProps<typeof DayPicker>) {
  const { language } = useLanguage();
  return (
    <DayPicker locale={language === 'th' ? th : enUS} weekStartsOn={1} showOutsideDays
      className={cn('relative p-3', className)}
      formatters={{ formatCaption: (month) => new Intl.DateTimeFormat(LOCALE_TAG[language], { month: 'long', year: 'numeric' }).format(month) }}
      classNames={{
        months: 'relative',
        month: 'space-y-4',
        nav: 'absolute inset-x-0 top-0 flex h-8 items-center justify-between',
        button_previous: 'flex size-[30px] items-center justify-center rounded border border-input bg-background text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:border-border disabled:opacity-50',
        button_next: 'flex size-[30px] items-center justify-center rounded border border-input bg-background text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:border-border disabled:opacity-50',
        month_caption: 'flex h-8 items-center justify-center px-9',
        caption_label: 'text-control font-medium',
        month_grid: 'w-full border-collapse',
        weekdays: 'flex',
        weekday: 'w-9 pb-2 text-center text-caption font-medium text-muted-foreground',
        week: 'flex w-full',
        day: 'relative size-9 p-0 text-center',
        day_button: 'relative size-9 rounded text-control font-normal outline-none hover:bg-muted focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:text-muted-foreground/40 disabled:hover:bg-transparent',
        range_middle: 'bg-muted',
        today: '[&>button]:font-semibold',
        outside: 'text-muted-foreground/70',
        hidden: 'invisible',
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) => orientation === 'left'
          ? <ChevronLeft aria-hidden="true" className="size-4" />
          : <ChevronRight aria-hidden="true" className="size-4" />,
        DayButton: TremorDayButton,
      }}
      {...props} />
  );
}
