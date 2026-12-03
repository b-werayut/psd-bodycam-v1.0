import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/renderPage';
import { RecordingDatePicker } from './RecordingDatePicker';

const now = new Date('2026-11-26T12:00:00+07:00');

describe('RecordingDatePicker', () => {
  it('applies an inclusive date range without exposing filter time inputs', async () => {
    const onChange = vi.fn();
    renderWithProviders(<RecordingDatePicker value={{ fromDay: '2026-11-23', toDay: '2026-11-25' }} now={now} onChange={onChange} />);
    expect(within(screen.getByRole('button', { name: 'ช่วงวันที่' })).getByText('23 พ.ย. 2569 – 25 พ.ย. 2569')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'ช่วงวันที่' }));
    const dialog = screen.getByRole('dialog', { name: 'ช่วงวันที่' });
    expect(dialog.querySelector('input')).toBeNull();
    const from = within(dialog).getByRole('combobox', { name: 'วันเริ่มต้น' });
    const to = within(dialog).getByRole('combobox', { name: 'วันสิ้นสุด' });
    const apply = within(dialog).getByRole('button', { name: 'ใช้ช่วงวันที่' });
    expect(from).toHaveValue('');
    expect(to).toBeDisabled();
    expect(apply).toBeDisabled();
    fireEvent.submit(apply);
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.selectOptions(from, '2026-11-22');
    expect(to).toBeEnabled();
    expect(apply).toBeDisabled();
    expect(within(to).getByRole('option', { name: '21 พ.ย. 2569' })).toBeDisabled();
    fireEvent.change(to, { target: { value: '2026-11-21' } });
    expect(from).toHaveValue('2026-11-22');
    expect(apply).toBeDisabled();
    fireEvent.submit(apply);
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.selectOptions(to, '2026-11-24');
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'ใช้ช่วงวันที่' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ fromDay: '2026-11-22', toDay: '2026-11-24' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('supports a single day and discards cancelled changes', async () => {
    const onChange = vi.fn();
    renderWithProviders(<RecordingDatePicker value={{ fromDay: '2026-11-25', toDay: '2026-11-25' }} now={now} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'ช่วงวันที่' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'วันเริ่มต้น' }), '2026-11-23');
    await userEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'ช่วงวันที่' }));
    expect(screen.getByRole('combobox', { name: 'วันเริ่มต้น' })).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'วันสิ้นสุด' })).toBeDisabled();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'วันเริ่มต้น' }), '2026-11-26');
    expect(screen.getByRole('combobox', { name: 'วันสิ้นสุด' })).toHaveValue('');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'วันสิ้นสุด' }), '2026-11-24');
    expect(screen.getByRole('combobox', { name: 'วันเริ่มต้น' })).toHaveValue('2026-11-26');
    expect(screen.getByRole('button', { name: 'ใช้ช่วงวันที่' })).toBeDisabled();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'วันสิ้นสุด' }), '2026-11-26');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'วันเริ่มต้น' }), '2026-11-24');
    expect(screen.getByRole('combobox', { name: 'วันสิ้นสุด' })).toHaveValue('');
    expect(screen.getByRole('button', { name: 'ใช้ช่วงวันที่' })).toBeDisabled();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'วันสิ้นสุด' }), '2026-11-24');
    expect(screen.getByRole('combobox', { name: 'วันเริ่มต้น' })).toHaveValue('2026-11-24');
    await userEvent.click(screen.getByRole('button', { name: 'ใช้ช่วงวันที่' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ fromDay: '2026-11-24', toDay: '2026-11-24' });
  });

  it('offers only the latest 30 Bangkok dates and supports selecting the full range', async () => {
    const onChange = vi.fn();
    renderWithProviders(<RecordingDatePicker value={{ fromDay: '2026-11-25', toDay: '2026-11-25' }} now={now} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'ช่วงวันที่' }));
    const dialog = screen.getByRole('dialog', { name: 'ช่วงวันที่' });
    const from = within(dialog).getByRole('combobox', { name: 'วันเริ่มต้น' });
    const to = within(dialog).getByRole('combobox', { name: 'วันสิ้นสุด' });
    for (const select of [from, to]) {
      const options = within(select).getAllByRole('option').filter((option) => option.getAttribute('value') !== '');
      expect(options).toHaveLength(30);
      expect(options[0]).toHaveValue('2026-10-28');
      expect(options[29]).toHaveValue('2026-11-26');
      expect(within(select).queryByRole('option', { name: '27 ต.ค. 2569' })).toBeNull();
      expect(within(select).queryByRole('option', { name: '27 พ.ย. 2569' })).toBeNull();
    }
    await userEvent.selectOptions(from, '2026-10-28');
    await userEvent.selectOptions(to, '2026-11-26');
    await userEvent.click(within(dialog).getByRole('button', { name: 'ใช้ช่วงวันที่' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ fromDay: '2026-10-28', toDay: '2026-11-26' });
  });
});
