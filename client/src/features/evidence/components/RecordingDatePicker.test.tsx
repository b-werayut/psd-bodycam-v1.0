import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '@/test/renderPage';
import { RecordingDatePicker } from './RecordingDatePicker';

const now = new Date('2026-11-26T12:00:00+07:00');
const value = { from: '2026-11-25T02:00:00.000Z', to: '2026-11-25T03:00:00.000Z' };

describe('RecordingDatePicker', () => {
  it('applies a multi-day range and both times only after confirmation', async () => {
    const onChange = vi.fn();
    renderWithProviders(<RecordingDatePicker value={value} now={now} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'ช่วงวันและเวลา' }));
    const dialog = screen.getByRole('dialog', { name: 'ช่วงวันและเวลา' });
    await userEvent.click(within(dialog).getByRole('button', { name: /ที่ 23 พฤศจิกายน 2026/ }));
    expect(within(dialog).getByRole('button', { name: 'ใช้ช่วงเวลานี้' })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: /ที่ 25 พฤศจิกายน 2026/ }));
    fireEvent.change(within(dialog).getByLabelText('เวลาเริ่มต้น'), { target: { value: '08:15:00' } });
    fireEvent.change(within(dialog).getByLabelText('เวลาสิ้นสุด'), { target: { value: '17:30:00' } });
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'ใช้ช่วงเวลานี้' }));
    expect(onChange).toHaveBeenCalledWith({ from: '2026-11-23T01:15:00.000Z', to: '2026-11-25T10:30:00.000Z' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('blocks reversed times on the same day', async () => {
    renderWithProviders(<RecordingDatePicker value={value} now={now} onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'ช่วงวันและเวลา' }));
    fireEvent.change(screen.getByLabelText('เวลาเริ่มต้น'), { target: { value: '11:00:00' } });
    expect(screen.getByRole('alert')).toHaveTextContent('เวลาสิ้นสุดต้องมากกว่าเวลาเริ่ม');
    expect(screen.getByRole('button', { name: 'ใช้ช่วงเวลานี้' })).toBeDisabled();
  });

  it('discards edits when cancelled and opens with the applied range', async () => {
    const onChange = vi.fn();
    renderWithProviders(<RecordingDatePicker value={value} now={now} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'ช่วงวันและเวลา' }));
    fireEvent.change(screen.getByLabelText('เวลาเริ่มต้น'), { target: { value: '07:00:00' } });
    await userEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    await userEvent.click(screen.getByRole('button', { name: 'ช่วงวันและเวลา' }));
    expect(screen.getByLabelText('เวลาเริ่มต้น')).toHaveValue('09:00:00');
    expect(onChange).not.toHaveBeenCalled();
  });
});
