import { ChevronDown } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select } from '@/components/ui/select';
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
  const selectedLabel = value.fromDay === value.toDay
    ? label(value.fromDay)
    : `${label(value.fromDay)} – ${label(value.toDay)}`;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id="evidence-day" type="button" variant="outline" aria-label={t('evidence.day')}
          title={selectedLabel}
          className="h-11 w-full min-w-0 justify-start px-3 py-1 font-normal">
          <span className="min-w-0 flex-1 truncate text-left text-control tabular-nums">{selectedLabel}</span>
          <ChevronDown data-icon="inline-end" aria-hidden="true" className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent role="dialog" aria-label={t('evidence.day')} side="bottom" align="end" className="w-80 p-0">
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
  const [dates, setDates] = useState(value);
  const days = selectableDays(now);
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      onApply(dates);
    }}>
      <div className="flex flex-col gap-4 p-4">
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor="evidence-from-day">{t('evidence.day.from')}</FieldLabel>
            <Select id="evidence-from-day" value={dates.fromDay} aria-describedby="evidence-date-range-hint"
              onChange={(event) => {
                const fromDay = event.target.value;
                setDates((current) => ({ fromDay, toDay: fromDay > current.toDay ? fromDay : current.toDay }));
              }}>
              {days.map((day) => <option key={day} value={day}>{formatDayMonthYear(`${day}T12:00:00+07:00`, language)}</option>)}
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="evidence-to-day">{t('evidence.day.to')}</FieldLabel>
            <Select id="evidence-to-day" value={dates.toDay} aria-describedby="evidence-date-range-hint"
              onChange={(event) => {
                const toDay = event.target.value;
                setDates((current) => ({ fromDay: toDay < current.fromDay ? toDay : current.fromDay, toDay }));
              }}>
              {days.map((day) => <option key={day} value={day}>{formatDayMonthYear(`${day}T12:00:00+07:00`, language)}</option>)}
            </Select>
          </Field>
        </FieldGroup>
        <p id="evidence-date-range-hint" className="text-caption text-muted-foreground">{t('evidence.day.hint')}</p>
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-border p-3">
        <Button type="button" variant="outline" onClick={onCancel}>{t('common.cancel')}</Button>
        <Button type="submit">{t('evidence.day.apply')}</Button>
      </div>
    </form>
  );
}
