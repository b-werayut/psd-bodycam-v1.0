import type { ComponentProps } from 'react';

type NativeDateTimePickerProps = Omit<ComponentProps<'input'>, 'onChange' | 'value' | 'min' | 'max'> & {
  id: string;
  label: string;
  value: string;
  min: string;
  max: string;
  precision?: 'minute' | 'second';
  onChange(value: string): void;
};

export function DateTimePicker({ label, value, min, max, onChange, precision = 'minute', ...props }: NativeDateTimePickerProps) {
  return (
    <input aria-label={label} type="datetime-local" step={precision === 'second' ? 'any' : undefined}
      value={value} min={min} max={max} onChange={(event) => onChange(event.target.value)} {...props} />
  );
}
