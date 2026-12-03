import { ChevronDown } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select } from '@/components/ui/select';
import { useLanguage } from '@/i18n/useLanguage';
import { formatDayMonthYear } from '@/lib/time';
import { isSelectableRecordingDateRange, selectableDays, type RecordingDateRange } from '../evidenceRange';

type DateRangeDraft =
  | { kind: 'empty' }
  | { kind: 'start-selected'; fromDay: string }
  | { kind: 'complete'; range: RecordingDateRange };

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
        <RecordingDateRangeForm now={now} onCancel={() => setOpen(false)}
          onApply={(range) => { onChange(range); setOpen(false); }} />
      </PopoverContent>
    </Popover>
  );
}

function RecordingDateRangeForm({ now, onApply, onCancel }: {
  now: Date;
  onApply: (range: RecordingDateRange) => void;
  onCancel: () => void;
}) {
  const { t, language } = useLanguage();
  const [draft, setDraft] = useState<DateRangeDraft>({ kind: 'empty' });
  const days = selectableDays(now).reverse();
  const fromDay = draft.kind === 'complete' ? draft.range.fromDay : draft.kind === 'start-selected' ? draft.fromDay : '';
  const toDay = draft.kind === 'complete' ? draft.range.toDay : '';
  const validRange = draft.kind === 'complete' && isSelectableRecordingDateRange(draft.range, now) ? draft.range : null;
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      if (validRange) onApply(validRange);
    }}>
      <div className="flex flex-col gap-4 p-4">
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor="evidence-from-day">{t('evidence.day.from')}</FieldLabel>
            <Select id="evidence-from-day" value={fromDay} aria-describedby="evidence-date-range-hint"
              onChange={(event) => {
                setDraft({ kind: 'start-selected', fromDay: event.target.value });
              }}>
              <option value="" disabled>{t('evidence.day.chooseStart')}</option>
              {days.map((day) => <option key={day} value={day}>{formatDayMonthYear(`${day}T12:00:00+07:00`, language)}</option>)}
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="evidence-to-day">{t('evidence.day.to')}</FieldLabel>
            <Select id="evidence-to-day" value={toDay} disabled={draft.kind === 'empty'} aria-describedby="evidence-date-range-hint"
              onChange={(event) => {
                if (draft.kind === 'empty') return;
                setDraft({ kind: 'complete', range: { fromDay, toDay: event.target.value } });
              }}>
              <option value="" disabled>{t(draft.kind === 'empty' ? 'evidence.day.chooseStartFirst' : 'evidence.day.chooseEnd')}</option>
              {days.map((day) => <option key={day} value={day} disabled={day < fromDay}>{formatDayMonthYear(`${day}T12:00:00+07:00`, language)}</option>)}
            </Select>
          </Field>
        </FieldGroup>
        <p id="evidence-date-range-hint" className="text-caption text-muted-foreground">{t('evidence.day.hint')}</p>
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-border p-3">
        <Button type="button" variant="outline" onClick={onCancel}>{t('common.cancel')}</Button>
        <Button type="submit" disabled={!validRange}>{t('evidence.day.apply')}</Button>
      </div>
    </form>
  );
}
