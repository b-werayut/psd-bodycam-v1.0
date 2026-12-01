import { screen, within } from '@testing-library/react';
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
    await userEvent.click(within(dialog).getByRole('button', { name: /ที่ 23 พฤศจิกายน 2026/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: /ที่ 25 พฤศจิกายน 2026/ }));
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'ใช้ช่วงวันที่' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ fromDay: '2026-11-23', toDay: '2026-11-25' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('supports a single day and discards cancelled changes', async () => {
    const onChange = vi.fn();
    renderWithProviders(<RecordingDatePicker value={{ fromDay: '2026-11-25', toDay: '2026-11-25' }} now={now} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'ช่วงวันที่' }));
    await userEvent.click(screen.getByRole('button', { name: /ที่ 23 พฤศจิกายน 2026/ }));
    await userEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'ช่วงวันที่' }));
    await userEvent.click(screen.getByRole('button', { name: /ที่ 24 พฤศจิกายน 2026/ }));
    await userEvent.click(screen.getByRole('button', { name: 'ใช้ช่วงวันที่' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ fromDay: '2026-11-24', toDay: '2026-11-24' });
  });

  it('allows all 30 Bangkok dates while disabling older/future dates', async () => {
    const onChange = vi.fn();
    renderWithProviders(<RecordingDatePicker value={{ fromDay: '2026-11-25', toDay: '2026-11-25' }} now={now} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'ช่วงวันที่' }));
    const dialog = screen.getByRole('dialog', { name: 'ช่วงวันที่' });
    expect(dialog).toHaveTextContent('พฤศจิกายน 2569');
    expect(within(dialog).getByRole('button', { name: /ที่ 26 พฤศจิกายน 2026/ })).toBeEnabled();
    expect(within(dialog).getByRole('button', { name: /ที่ 27 พฤศจิกายน 2026/ })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'ไปเดือนก่อนหน้า' }));
    expect(within(dialog).getByRole('button', { name: /ที่ 28 ตุลาคม 2026/ })).toBeEnabled();
    expect(within(dialog).getByRole('button', { name: /ที่ 27 ตุลาคม 2026/ })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: /ที่ 28 ตุลาคม 2026/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'ไปเดือนถัดไป' }));
    await userEvent.click(within(dialog).getByRole('button', { name: /ที่ 26 พฤศจิกายน 2026/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'ใช้ช่วงวันที่' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ fromDay: '2026-10-28', toDay: '2026-11-26' });
  });
});
