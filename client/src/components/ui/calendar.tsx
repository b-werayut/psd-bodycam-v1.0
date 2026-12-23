import * as React from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { DayButton, DayPicker, getDefaultClassNames, type Modifiers } from 'react-day-picker';

import { buttonVariants, type ButtonProps } from '@/components/ui/button';
import { translate } from '@/i18n/translate';
import { cn } from '@/lib/utils';

const calendarPanelWidth = 'w-[17.5rem] [@media(pointer:coarse)]:w-[20.875rem]';

type CalendarProps = React.ComponentProps<typeof DayPicker> & {
  buttonVariant?: ButtonProps['variant'];
};

function calendarText(locale: string) {
  const language = locale.startsWith('th') ? 'th' : 'en';
  const calendar = language === 'th' ? 'buddhist' : 'gregory';
  const month = new Intl.DateTimeFormat(locale, { calendar, month: 'long', year: 'numeric' });
  const year = new Intl.DateTimeFormat(locale, { calendar, year: 'numeric' });
  const day = new Intl.DateTimeFormat(locale, {
    calendar, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });

  function labelDay(date: Date, modifiers?: Modifiers) {
    let label = day.format(date);
    if (modifiers?.today) label = translate(language, 'common.calendar.today', { date: label });
    if (modifiers?.selected) label = translate(language, 'common.calendar.selected', { date: label });
    return label;
  }

  return {
    formatters: { formatCaption: month.format, formatYearDropdown: year.format },
    labels: { labelGrid: month.format, labelDayButton: labelDay, labelGridcell: labelDay },
  };
}

function Calendar({
  className,
  classNames,
  locale,
  formatters,
  labels,
  showOutsideDays = true,
  buttonVariant = 'ghost',
  components,
  ...props
}: CalendarProps) {
  const defaults = getDefaultClassNames();
  const text = React.useMemo(() => calendarText(locale?.code ?? 'en-US'), [locale?.code]);
  const navigationButton = cn(
    buttonVariants({ variant: buttonVariant, size: 'icon' }),
    'select-none text-muted-foreground hover:text-ink focus-visible:ring-inset focus-visible:ring-offset-0 aria-disabled:pointer-events-none aria-disabled:opacity-40',
  );

  return (
    <DayPicker
      locale={locale}
      formatters={{ ...text.formatters, ...formatters }}
      labels={{ ...text.labels, ...labels }}
      showOutsideDays={showOutsideDays}
      className={cn('relative min-w-0 text-popover-foreground tabular-nums', className)}
      classNames={{
        root: defaults.root,
        months: cn('relative flex', defaults.months),
        month: cn('min-w-0 flex-1 border-border p-3 [&+&]:border-l', defaults.month),
        nav: cn('absolute inset-x-3 top-3 z-10 flex justify-between pointer-events-none [&>button]:pointer-events-auto', defaults.nav),
        button_previous: cn(navigationButton, defaults.button_previous),
        button_next: cn(navigationButton, defaults.button_next),
        month_caption: cn(
          'flex h-11 items-center justify-center px-11 [@media(pointer:fine)]:h-9 [@media(pointer:fine)]:px-9',
          defaults.month_caption,
        ),
        caption_label: cn('select-none text-control font-semibold text-ink', defaults.caption_label),
        month_grid: cn('mt-2 w-full table-fixed border-collapse', defaults.month_grid),
        weekday: cn('h-8 text-center text-caption font-medium text-muted-foreground', defaults.weekday),
        day: cn('relative p-0 text-center align-middle', defaults.day),
        day_button: cn(
          'relative flex h-11 w-full items-center justify-center rounded-lg text-control outline-none [@media(pointer:fine)]:h-9',
          'hover:bg-accent hover:text-ink focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          'disabled:cursor-not-allowed disabled:text-muted-foreground/50 disabled:hover:bg-transparent',
          defaults.day_button,
        ),
        range_middle: cn('bg-accent', defaults.range_middle),
        today: cn('[&>button]:font-semibold', defaults.today),
        outside: cn('text-muted-foreground', defaults.outside),
        hidden: cn('invisible', defaults.hidden),
        ...classNames,
      }}
      components={{
        Chevron: ({ className: iconClassName, orientation, ...iconProps }) => {
          if (orientation === 'left') {
            return <ChevronLeft className={cn('size-4', iconClassName)} {...iconProps} />;
          }
          if (orientation === 'right') {
            return <ChevronRight className={cn('size-4', iconClassName)} {...iconProps} />;
          }
          return <ChevronDown className={cn('size-4', iconClassName)} {...iconProps} />;
        },
        DayButton: CalendarDayButton,
        ...components,
      }}
      {...props}
    />
  );
}

function CalendarDayButton({
  className,
  day,
  modifiers,
  ...props
}: React.ComponentProps<typeof DayButton>) {
  const endpoint = modifiers.selected && !modifiers.range_middle;

  return (
    <DayButton
      day={day}
      modifiers={modifiers}
      data-day={day.date.toLocaleDateString()}
      data-range-start={modifiers.range_start}
      data-range-end={modifiers.range_end}
      data-range-middle={modifiers.range_middle}
      className={cn(
        className,
        endpoint && 'bg-primary font-semibold text-primary-foreground hover:bg-primary hover:text-primary-foreground focus-visible:ring-primary-foreground',
        modifiers.range_middle && 'rounded-none text-ink hover:bg-primary/10',
        modifiers.range_start && !modifiers.range_end && 'rounded-r-none',
        modifiers.range_end && !modifiers.range_start && 'rounded-l-none',
      )}
      {...props}
    >
      {props.children}
      {modifiers.today ? (
        <span aria-hidden="true" className={cn(
          'absolute bottom-1 left-1/2 h-0.5 w-3 -translate-x-1/2 rounded-full bg-primary dark:bg-link',
          endpoint && 'bg-primary-foreground dark:bg-primary-foreground',
          modifiers.disabled && 'bg-muted-foreground/50 dark:bg-muted-foreground/50',
        )} />
      ) : null}
    </DayButton>
  );
}

export { Calendar, CalendarDayButton, calendarPanelWidth, type CalendarProps };
