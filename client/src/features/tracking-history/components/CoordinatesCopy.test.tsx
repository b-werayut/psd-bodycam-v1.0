import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '@/test/renderPage';
import { CoordinatesCopy } from './CoordinatesCopy';

const useClipboard = (writeText: (text: string) => Promise<void>) =>
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

describe('CoordinatesCopy', () => {
  it('shows the coordinates with six decimals and copies them', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    useClipboard(writeText);
    renderWithProviders(<CoordinatesCopy lat={13.7563309} lng={100.5017651} label="จุดเริ่ม" />);
    expect(screen.getByText('13.756331, 100.501765')).toBeInTheDocument();
    const copy = screen.getByRole('button', { name: 'คัดลอกพิกัด จุดเริ่ม' });
    expect(copy).toHaveAttribute('data-tooltip', 'คัดลอกพิกัด');
    await userEvent.click(copy);
    expect(writeText).toHaveBeenCalledExactlyOnceWith('13.756331, 100.501765');
    expect(await screen.findByText('คัดลอกพิกัดแล้ว')).toBeInTheDocument();
  });

  it('says so when the browser refuses to copy', async () => {
    useClipboard(vi.fn<(text: string) => Promise<void>>().mockRejectedValue(new Error('denied')));
    renderWithProviders(<CoordinatesCopy lat={-0.1234567} lng={7.0000004} label="จุดสุดท้าย" />);
    expect(screen.getByText('-0.123457, 7.000000')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'คัดลอกพิกัด จุดสุดท้าย' }));
    expect(await screen.findByText('คัดลอกพิกัดไม่สำเร็จ')).toBeInTheDocument();
  });
});
