import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DateRange } from 'react-day-picker';
import { enUS, th } from 'react-day-picker/locale';
import { describe, expect, it, vi } from 'vitest';

import { Calendar } from './calendar';
import { DateRangePicker, dateRangeFromStrings, dateRangeToStrings } from './calendar-range-select';

function dayButton(date: Date): HTMLElement {
  const button = document.querySelector<HTMLElement>(`[data-day="${date.toLocaleDateString()}"]`);
  if (!button) throw new Error('day not rendered');
  return button;
}

function Harness({ initial, onChange }: { initial?: DateRange; onChange: (range: DateRange | undefined) => void }) {
  const [value, setValue] = useState<DateRange | undefined>(initial);
  return (
    <DateRangePicker
      value={value}
      onChange={(range) => {
        onChange(range);
        setValue(range);
      }}
      language="en"
      ariaLabel="Date range"
      placeholder="Choose a date range"
      selectEndLabel="Choose an end date"
      clearLabel="Clear"
    />
  );
}

describe('DateRangePicker', () => {
  it('exposes its accessible name with compact tabular date typography', () => {
    render(
      <DateRangePicker
        value={{
          from: new Date(2026, 8, 9),
          to: new Date(2026, 8, 10),
        }}
        onChange={vi.fn()}
        language="th"
        ariaLabel="ช่วงวันที่"
        placeholder="เลือกช่วงวันที่"
        selectEndLabel="เลือกวันสิ้นสุด"
        clearLabel="ล้าง"
      />,
    );

    expect(screen.getByRole('button', { name: 'ช่วงวันที่' })).toHaveClass(
      'text-control',
      '[@media(pointer:coarse)]:text-field',
      'tabular-nums',
    );
  });

  it('keeps compact control typography when showing its placeholder', () => {
    render(
      <DateRangePicker
        onChange={vi.fn()}
        language="en"
        ariaLabel="Date range"
        placeholder="Choose a date range"
        selectEndLabel="Choose an end date"
        clearLabel="Clear"
      />,
    );

    expect(screen.getByRole('button', { name: 'Date range' })).toHaveClass(
      'text-control',
      '[@media(pointer:coarse)]:text-field',
    );
    expect(screen.getByText('Choose a date range')).toHaveClass('text-placeholder');
  });

  it('starts a new range on the first click and closes once the end is picked', async () => {
    const onChange = vi.fn();
    render(<Harness initial={{ from: new Date(2026, 8, 9), to: new Date(2026, 8, 10) }} onChange={onChange} />);

    await userEvent.click(screen.getByRole('button', { name: 'Date range' }));
    await userEvent.click(dayButton(new Date(2026, 8, 14)));
    expect(onChange).toHaveBeenLastCalledWith({ from: new Date(2026, 8, 14), to: undefined });
    expect(screen.getByRole('button', { name: 'Date range' })).toHaveTextContent('Choose an end date');

    await userEvent.click(dayButton(new Date(2026, 8, 16)));
    expect(onChange).toHaveBeenLastCalledWith({ from: new Date(2026, 8, 14), to: new Date(2026, 8, 16) });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('days outside minDate and maxDate are disabled', async () => {
    const onChange = vi.fn();
    render(
      <DateRangePicker
        value={{ from: new Date(2026, 8, 10), to: new Date(2026, 8, 12) }}
        onChange={onChange}
        language="en"
        ariaLabel="Date range"
        placeholder="Choose a date range"
        selectEndLabel="Choose an end date"
        clearLabel="Clear"
        minDate={new Date(2026, 8, 5)}
        maxDate={new Date(2026, 8, 20)}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Date range' }));
    expect(dayButton(new Date(2026, 8, 4))).toBeDisabled();
    expect(dayButton(new Date(2026, 8, 21))).toBeDisabled();
    expect(dayButton(new Date(2026, 8, 5))).toBeEnabled();
    expect(dayButton(new Date(2026, 8, 20))).toBeEnabled();
    expect(screen.getByRole('button', { name: /previous month/i })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: /next month/i })).toHaveAttribute('aria-disabled', 'true');

    await userEvent.click(dayButton(new Date(2026, 8, 21)));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('moves day focus with the keyboard and returns focus to the trigger after selection', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const from = new Date(2026, 8, 9);
    const to = new Date(2026, 8, 10);
    render(<Harness initial={{ from, to }} onChange={onChange} />);
    const trigger = screen.getByRole('button', { name: 'Date range' });
    await user.click(trigger);
    await user.click(dayButton(from));
    await user.keyboard('{ArrowRight}');
    expect(dayButton(to)).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenLastCalledWith({ from, to });
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('keeps every day and month reachable without limits', async () => {
    render(<Harness initial={{ from: new Date(2026, 8, 9), to: new Date(2026, 8, 10) }} onChange={vi.fn()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Date range' }));
    expect(dayButton(new Date(2026, 8, 1))).toBeEnabled();
    expect(dayButton(new Date(2026, 8, 30))).toBeEnabled();
    expect(screen.getByRole('button', { name: /previous month/i })).not.toHaveAttribute('aria-disabled');
    expect(screen.getByRole('button', { name: /next month/i })).not.toHaveAttribute('aria-disabled');
  });

  it('clears the chosen range', async () => {
    const onChange = vi.fn();
    render(<Harness initial={{ from: undefined, to: new Date(2026, 8, 10) }} onChange={onChange} />);

    await userEvent.click(screen.getByRole('button', { name: 'Date range' }));
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));

    expect(onChange).toHaveBeenLastCalledWith(undefined);
    expect(screen.getByRole('button', { name: 'Date range' })).toHaveTextContent('Choose a date range');
  });
});

describe('date range strings', () => {
  it('converts between strings and ranges with an open end', () => {
    expect(dateRangeFromStrings('', '')).toBeUndefined();
    expect(dateRangeFromStrings('2026-09-09', '')).toEqual({ from: new Date(2026, 8, 9), to: undefined });
    expect(dateRangeFromStrings('', '2026-09-10')).toEqual({ from: undefined, to: new Date(2026, 8, 10) });
    expect(dateRangeToStrings({ from: new Date(2026, 8, 9), to: undefined })).toEqual({
      dateFrom: '2026-09-09',
      dateTo: '',
    });
    expect(dateRangeToStrings(undefined)).toEqual({ dateFrom: '', dateTo: '' });
  });
});

describe('Calendar', () => {
  it('keeps month names and day announcements in the displayed calendar across New Year and language changes', () => {
    const from = new Date(2026, 11, 31);
    const to = new Date(2027, 0, 1);
    const range = { from, to };
    const props = { defaultMonth: from, today: from, numberOfMonths: 2, showOutsideDays: false };
    const { rerender } = render(<Calendar {...props} locale={th} mode="range" selected={range} />);

    for (const name of ['ธันวาคม 2569', 'มกราคม 2570']) {
      expect(screen.getByText(name)).toBeVisible();
      expect(screen.getByRole('grid', { name })).toBeVisible();
    }
    expect(dayButton(from)).toHaveAccessibleName('วันนี้, วันพฤหัสบดีที่ 31 ธันวาคม 2569, เลือกแล้ว');
    expect(dayButton(to)).toHaveAccessibleName('วันศุกร์ที่ 1 มกราคม 2570, เลือกแล้ว');

    rerender(<Calendar {...props} locale={enUS} mode="range" selected={range} />);
    for (const name of ['December 2026', 'January 2027']) {
      expect(screen.getByText(name)).toBeVisible();
      expect(screen.getByRole('grid', { name })).toBeVisible();
    }
    expect(dayButton(from)).toHaveAccessibleName(/^Today, Thursday, December 31.*2026, selected$/);
    expect(dayButton(to)).toHaveAccessibleName(/^Friday, January 1.*2027, selected$/);
  });

  it('uses Buddhist years for read-only day cells and year options while retaining the actual year value', () => {
    const today = new Date(2028, 1, 29);
    render(
      <Calendar
        locale={th}
        today={today}
        defaultMonth={today}
        captionLayout="dropdown"
        startMonth={new Date(2027, 0, 1)}
        endMonth={new Date(2029, 11, 1)}
      />,
    );
    expect(screen.getByRole('gridcell', { name: 'วันนี้, วันอังคารที่ 29 กุมภาพันธ์ 2571' })).toBeVisible();
    expect(screen.getByRole('option', { name: /2571/ })).toHaveValue('2028');
  });

  it('draws a down chevron for the month and year dropdowns', () => {
    const { container } = render(
      <Calendar
        mode="single"
        captionLayout="dropdown"
        defaultMonth={new Date(2026, 8, 1)}
        startMonth={new Date(2025, 0, 1)}
        endMonth={new Date(2027, 11, 1)}
      />,
    );
    expect(screen.getAllByRole('combobox').length).toBeGreaterThan(0);
    expect(container.querySelector('svg.lucide-chevron-down')).not.toBeNull();
  });
});
