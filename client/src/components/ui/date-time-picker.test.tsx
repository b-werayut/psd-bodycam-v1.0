import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '@/test/renderPage';
import { DateTimePicker } from './date-time-picker';

const MIN = '2026-09-08T07:30';
const MAX = '2026-12-08T18:30';

function Harness({ initial = '2026-12-07T09:15', onChange = vi.fn() } = {}) {
  const [value, setValue] = useState(initial);
  return <DateTimePicker id="start" label="วันและเวลาเริ่มต้น" value={value} min={MIN} max={MAX}
    onChange={(next) => { onChange(next); setValue(next); }} />;
}

const SECOND_MIN = '2026-12-06T09:00:10.500';
const SECOND_MAX = '2026-12-08T18:30:45.250';

function SecondHarness({ initial, onChange = vi.fn() }: { initial: string; onChange?: (value: string) => void }) {
  const [value, setValue] = useState(initial);
  return <DateTimePicker id="clip" label="วันและเวลาเริ่มต้น" precision="second" value={value} min={SECOND_MIN} max={SECOND_MAX}
    onChange={(next) => { onChange(next); setValue(next); }} />;
}

const trigger = () => screen.getByRole('button', { name: 'วันและเวลาเริ่มต้น' });
const apply = () => screen.getByRole('button', { name: 'ยืนยัน' });
const dayButton = (day: string) => {
  const button = document.querySelector<HTMLElement>(`[data-day="${new Date(`${day}T12:00:00`).toLocaleDateString()}"]`);
  if (!button) throw new Error(`Day ${day} is not displayed`);
  return button;
};

describe('DateTimePicker', () => {
  it('commits the selected day, hour and minute only after Apply', async () => {
    const user = userEvent.setup();
    const changed = vi.fn();
    renderWithProviders(<Harness onChange={changed} />);
    expect(trigger()).toHaveTextContent('7 ธ.ค. 2569');
    expect(trigger()).toHaveTextContent('09:15');
    await user.click(trigger());
    const picker = screen.getByRole('dialog', { name: 'วันและเวลาเริ่มต้น' });
    expect(within(picker).getByText('ธันวาคม 2569')).toBeVisible();
    expect(within(picker).queryByRole('combobox', { name: 'วินาที' })).toBeNull();
    await user.click(dayButton('2026-12-06'));
    await user.selectOptions(within(picker).getByRole('combobox', { name: 'ชั่วโมง' }), '10');
    await user.selectOptions(within(picker).getByRole('combobox', { name: 'นาที' }), '45');
    expect(changed).not.toHaveBeenCalled();
    await user.click(within(picker).getByRole('button', { name: 'ยืนยัน' }));
    expect(changed).toHaveBeenCalledExactlyOnceWith('2026-12-06T10:45');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(trigger()).toHaveFocus();
    expect(trigger()).toHaveTextContent('10:45');
  });

  it('discards pending edits on Cancel and Escape', async () => {
    const user = userEvent.setup();
    const changed = vi.fn();
    renderWithProviders(<Harness onChange={changed} />);
    await user.click(trigger());
    await user.selectOptions(screen.getByRole('combobox', { name: 'ชั่วโมง' }), '11');
    await user.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    await user.click(trigger());
    expect(screen.getByRole('combobox', { name: 'ชั่วโมง' })).toHaveValue('09');
    await user.selectOptions(screen.getByRole('combobox', { name: 'ชั่วโมง' }), '12');
    await user.keyboard('{Escape}');
    await user.click(trigger());
    expect(screen.getByRole('combobox', { name: 'ชั่วโมง' })).toHaveValue('09');
    expect(changed).not.toHaveBeenCalled();
  });

  it('blocks days and times outside the retained interval including the boundary minutes', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness initial={MIN} />);
    await user.click(trigger());
    expect(dayButton('2026-09-07')).toBeDisabled();
    const hours = screen.getByRole('combobox', { name: 'ชั่วโมง' });
    const minutes = screen.getByRole('combobox', { name: 'นาที' });
    expect(within(hours).getByRole('option', { name: '06' })).toBeDisabled();
    expect(within(hours).getByRole('option', { name: '07' })).toBeEnabled();
    expect(within(minutes).getByRole('option', { name: '29' })).toBeDisabled();
    expect(within(minutes).getByRole('option', { name: '30' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'ยกเลิก' }));
  });

  it('starts empty, selects a date and disables future times on the final day', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness initial="" />);
    expect(trigger()).toHaveTextContent('เลือกวันและเวลา');
    await user.click(trigger());
    expect(screen.getByRole('combobox', { name: 'ชั่วโมง' })).toBeDisabled();
    expect(apply()).toBeDisabled();
    await user.click(dayButton('2026-12-08'));
    expect(within(screen.getByRole('combobox', { name: 'ชั่วโมง' })).getByRole('option', { name: '19' })).toBeDisabled();
    await user.selectOptions(screen.getByRole('combobox', { name: 'ชั่วโมง' }), '18');
    await user.selectOptions(screen.getByRole('combobox', { name: 'นาที' }), '30');
    expect(within(screen.getByRole('combobox', { name: 'นาที' })).getByRole('option', { name: '31' })).toBeDisabled();
    expect(apply()).toBeEnabled();
    expect(dayButton('2026-12-09')).toBeDisabled();
  });

  it('explains an invalid draft and accepts a correction without losing the selected day', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness initial="2026-12-08T17:59" />);
    await user.click(trigger());
    await user.selectOptions(screen.getByRole('combobox', { name: 'ชั่วโมง' }), '18');
    expect(screen.getByRole('alert')).toHaveTextContent('กรุณาเลือกเวลาในช่วง 8 ก.ย. 2569 · 07:30 – 8 ธ.ค. 2569 · 18:30');
    expect(screen.getByRole('combobox', { name: 'นาที' })).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('combobox', { name: 'นาที' })).toHaveAccessibleDescription(/กรุณาเลือกเวลาในช่วง/);
    expect(apply()).toBeDisabled();
    await user.selectOptions(screen.getByRole('combobox', { name: 'นาที' }), '30');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'นาที' })).not.toHaveAttribute('aria-invalid');
    expect(apply()).toBeEnabled();
  });

  it('blocks a stored time before the earliest minute and accepts the exact lower bound', async () => {
    const user = userEvent.setup();
    const changed = vi.fn();
    renderWithProviders(<Harness initial="2026-09-08T07:29" onChange={changed} />);
    await user.click(trigger());
    expect(screen.getByRole('alert')).toBeVisible();
    await user.selectOptions(screen.getByRole('combobox', { name: 'นาที' }), '30');
    await user.click(apply());
    expect(changed).toHaveBeenCalledWith(MIN);
  });

  it('supports English labels and forwards disabled and invalid states to the trigger', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem('bodycam.language', 'en');
    const changed = vi.fn();
    const rendered = renderWithProviders(<DateTimePicker id="english-picker" label="Start" value="2026-12-07T09:15"
      min={MIN} max={MAX} onChange={changed} disabled aria-invalid aria-describedby="error" />);
    expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Start' })).toHaveAttribute('aria-invalid', 'true');
    rendered.unmount();
    renderWithProviders(<DateTimePicker label="Start" value="2026-12-07T09:15" min={MIN} max={MAX} onChange={changed} />);
    expect(screen.getByRole('button', { name: 'Start' })).toHaveTextContent('7 Dec 2026');
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(screen.getByText('December 2026')).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Minute' })).toHaveValue('15');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(changed).toHaveBeenCalledWith('2026-12-07T09:15');
  });

  describe('with second precision', () => {
    it('shows seconds and keeps the exact lower bound when its second is chosen', async () => {
      const user = userEvent.setup();
      const changed = vi.fn();
      renderWithProviders(<SecondHarness initial="2026-12-07T09:15:30" onChange={changed} />);
      expect(trigger()).toHaveTextContent('09:15:30');
      await user.click(trigger());
      const seconds = screen.getByRole('combobox', { name: 'วินาที' });
      expect(seconds).toHaveValue('30');
      expect(within(seconds).getByRole('option', { name: '00' })).toBeEnabled();
      await user.click(dayButton('2026-12-06'));
      await user.selectOptions(screen.getByRole('combobox', { name: 'ชั่วโมง' }), '09');
      await user.selectOptions(screen.getByRole('combobox', { name: 'นาที' }), '00');
      expect(within(seconds).getByRole('option', { name: '09' })).toBeDisabled();
      await user.selectOptions(seconds, '10');
      await user.click(apply());
      expect(changed).toHaveBeenCalledExactlyOnceWith(SECOND_MIN);
    });

    it('explains a second past the upper bound and accepts the exact upper bound', async () => {
      const user = userEvent.setup();
      const changed = vi.fn();
      renderWithProviders(<SecondHarness initial="2026-12-08T18:29:50" onChange={changed} />);
      await user.click(trigger());
      await user.selectOptions(screen.getByRole('combobox', { name: 'นาที' }), '30');
      expect(screen.getByRole('alert')).toHaveTextContent('กรุณาเลือกเวลาในช่วง 6 ธ.ค. 2569 · 09:00:10 – 8 ธ.ค. 2569 · 18:30:45');
      expect(apply()).toBeDisabled();
      await user.selectOptions(screen.getByRole('combobox', { name: 'วินาที' }), '45');
      expect(screen.queryByRole('alert')).toBeNull();
      await user.click(apply());
      expect(changed).toHaveBeenCalledExactlyOnceWith(SECOND_MAX);
    });

    it('keeps the stored fraction of the current value and starts an empty value at midnight', async () => {
      const user = userEvent.setup();
      const changed = vi.fn();
      const rendered = renderWithProviders(<SecondHarness initial="2026-12-07T09:15:30.750" onChange={changed} />);
      await user.click(trigger());
      await user.click(apply());
      expect(changed).toHaveBeenCalledExactlyOnceWith('2026-12-07T09:15:30.750');
      rendered.unmount();
      renderWithProviders(<SecondHarness initial="" />);
      await user.click(trigger());
      expect(screen.getByRole('combobox', { name: 'วินาที' })).toHaveValue('00');
      expect(screen.getByRole('combobox', { name: 'วินาที' })).toBeDisabled();
    });
  });
});
