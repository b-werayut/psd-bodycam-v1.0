import { useId } from 'react';

import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';
import { FieldLabel } from './field';
import { Select } from './select';

const TIME_SEGMENTS = [
  { key: 'hour', start: 0, count: 24 },
  { key: 'minute', start: 3, count: 60 },
  { key: 'second', start: 6, count: 60 },
] as const;

export type TimePrecision = 'minute' | 'second';

export function TimePicker({ value, onChange, disabled, min, max, invalid, errorId, precision }: {
  value: string;
  onChange(value: string): void;
  disabled: boolean;
  min: string;
  max: string;
  invalid?: boolean;
  errorId?: string | undefined;
  precision: TimePrecision;
}) {
  const { t } = useLanguage();
  const id = useId();
  const timeLength = precision === 'second' ? 8 : 5;
  return (
    <div className={cn('grid items-center gap-2 [&_svg]:right-2',
      precision === 'second' ? 'grid-cols-[1fr_auto_1fr_auto_1fr]' : 'grid-cols-[1fr_auto_1fr]')}>
      {TIME_SEGMENTS.slice(0, precision === 'second' ? 3 : 2).map(({ key, start, count }) => {
        const controlId = `${id}-${key}`;
        const label = t(`common.dateTime.${key}`);
        return (
          <div key={key} className={cn('min-w-0', key === 'minute' && 'col-start-3', key === 'second' && 'col-start-5')}>
            <FieldLabel htmlFor={controlId} className="sr-only">{label}</FieldLabel>
            <Select id={controlId} disabled={disabled} value={value.slice(start, start + 2)}
              aria-invalid={invalid ? true : undefined} aria-describedby={errorId}
              className="h-8 rounded px-2 pr-6 tabular-nums [@media(pointer:coarse)]:h-9" onChange={(event) => {
                const next = event.target.value;
                onChange(value.slice(0, start) + next + value.slice(start + 2));
              }}>
              {Array.from({ length: count }, (_, index) => {
                const option = String(index).padStart(2, '0');
                const prefix = value.slice(0, start) + option;
                const unavailable = prefix.padEnd(timeLength, ':59') < min || prefix.padEnd(timeLength, ':00') > max;
                return <option key={option} value={option} disabled={unavailable}>{option}</option>;
              })}
            </Select>
          </div>
        );
      })}
      <span aria-hidden="true" className="col-start-2 row-start-1 text-control text-muted-foreground">:</span>
      {precision === 'second' ? <span aria-hidden="true" className="col-start-4 row-start-1 text-control text-muted-foreground">:</span> : null}
    </div>
  );
}
