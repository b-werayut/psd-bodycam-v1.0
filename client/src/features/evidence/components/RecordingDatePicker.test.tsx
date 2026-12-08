import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { renderWithProviders } from '@/test/renderPage';
import { RecordingDatePicker } from './RecordingDatePicker';

const now = new Date('2026-11-26T12:00:00+07:00');
const realMatchMedia = window.matchMedia;

const trigger = () => screen.getByRole('button', { name: 'ช่วงวันที่' });
const apply = () => screen.getByRole('button', { name: 'ยืนยัน' });
const dayButton = (day: string) => {
  const button = document.querySelector<HTMLElement>(`[data-day="${new Date(`${day}T12:00:00`).toLocaleDateString()}"]`);
  if (!button) throw new Error(`Day ${day} is not displayed`);
  return button;
};

function wideScreen() {
  const listeners = new Set<() => void>();
  const media = {
    matches: true,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: vi.fn((_: string, listener: () => void) => listeners.delete(listener)),
  };
  window.matchMedia = ((query: string) => query === '(min-width: 768px)' ? media : realMatchMedia(query)) as typeof window.matchMedia;
  return {
    media,
    resize(matches: boolean) {
      media.matches = matches;
      act(() => listeners.forEach((listener) => listener()));
    },
  };
}

describe('RecordingDatePicker', () => {
  afterEach(() => {
    window.matchMedia = realMatchMedia;
  });

  it('applies an inclusive date range picked on the calendar', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithProviders(<RecordingDatePicker value={{ fromDay: '2026-11-23', toDay: '2026-11-25' }} now={now} onChange={onChange} />);
    expect(within(trigger()).getByText('23 พ.ย. 2569 – 25 พ.ย. 2569')).toBeInTheDocument();
    expect(trigger()).toHaveAttribute('title', '23 พ.ย. 2569 – 25 พ.ย. 2569');
    await user.click(trigger());
    const dialog = screen.getByRole('dialog', { name: 'ช่วงวันที่' });
    expect(dialog.querySelector('input')).toBeNull();
    expect(within(dialog).getByText('เลือกวันเริ่มต้นและวันสิ้นสุด')).toBeInTheDocument();
    expect(apply()).toBeDisabled();
    await user.click(dayButton('2026-11-24'));
    expect(apply()).toBeDisabled();
    await user.click(dayButton('2026-11-22'));
    expect(within(dialog).getByText('22 พ.ย. 2569 – 24 พ.ย. 2569')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    await user.click(apply());
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ fromDay: '2026-11-22', toDay: '2026-11-24' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('supports a single day, restarts a finished range and discards cancelled changes', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithProviders(<RecordingDatePicker value={{ fromDay: '2026-11-25', toDay: '2026-11-25' }} now={now} onChange={onChange} />);
    expect(within(trigger()).getByText('25 พ.ย. 2569')).toBeInTheDocument();
    await user.click(trigger());
    await user.click(dayButton('2026-11-23'));
    await user.click(dayButton('2026-11-24'));
    await user.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(onChange).not.toHaveBeenCalled();
    await user.click(trigger());
    expect(screen.getByText('เลือกวันเริ่มต้นและวันสิ้นสุด')).toBeInTheDocument();
    expect(apply()).toBeDisabled();
    await user.click(dayButton('2026-11-20'));
    await user.click(dayButton('2026-11-21'));
    expect(apply()).toBeEnabled();
    await user.click(dayButton('2026-11-24'));
    expect(screen.getByText('เลือกวันเริ่มต้นและวันสิ้นสุด')).toBeInTheDocument();
    expect(apply()).toBeDisabled();
    await user.click(dayButton('2026-11-24'));
    expect(within(screen.getByRole('dialog')).getByText('24 พ.ย. 2569')).toBeInTheDocument();
    await user.click(apply());
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ fromDay: '2026-11-24', toDay: '2026-11-24' });
  });

  it('offers only the latest 30 Bangkok dates and quick ranges', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithProviders(<RecordingDatePicker value={{ fromDay: '2026-11-25', toDay: '2026-11-25' }} now={now} onChange={onChange} />);
    await user.click(trigger());
    expect(screen.getByText('พฤศจิกายน 2569')).toBeVisible();
    expect(dayButton('2026-10-27')).toBeDisabled();
    expect(dayButton('2026-10-28')).toBeEnabled();
    expect(dayButton('2026-11-26')).toBeEnabled();
    expect(dayButton('2026-11-27')).toBeDisabled();
    const presets = screen.getByRole('complementary', { name: 'ช่วงเวลาสำเร็จรูป' });
    await user.click(within(presets).getByRole('button', { name: 'วันนี้' }));
    expect(within(presets).getByRole('button', { name: 'วันนี้' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(presets).getByRole('button', { name: '7 วันล่าสุด' }));
    expect(within(presets).getByRole('button', { name: 'วันนี้' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('20 พ.ย. 2569 – 26 พ.ย. 2569')).toBeInTheDocument();
    await user.click(within(presets).getByRole('button', { name: '30 วันล่าสุด' }));
    expect(within(presets).getByRole('button', { name: '30 วันล่าสุด' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(apply());
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ fromDay: '2026-10-28', toDay: '2026-11-26' });
  });

  it('shows two months on wide screens and follows viewport changes', async () => {
    const user = userEvent.setup();
    const screenSize = wideScreen();
    renderWithProviders(<RecordingDatePicker value={{ fromDay: '2026-11-25', toDay: '2026-11-25' }} now={now} onChange={vi.fn()} />);
    await user.click(trigger());
    expect(screen.getByText('ตุลาคม 2569')).toBeVisible();
    expect(screen.getByText('พฤศจิกายน 2569')).toBeVisible();
    expect(screen.getAllByRole('grid')).toHaveLength(2);
    screenSize.resize(false);
    expect(screen.getAllByRole('grid')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(screenSize.media.removeEventListener).toHaveBeenCalledOnce();
  });

  it('cannot open and closes an open calendar while disabled', async () => {
    const user = userEvent.setup();
    const value = { fromDay: '2026-11-25', toDay: '2026-11-25' };
    const wrapper = ({ children }: { children: ReactNode }) => <LanguageProvider>{children}</LanguageProvider>;
    const { rerender } = render(<RecordingDatePicker value={value} now={now} onChange={vi.fn()} />, { wrapper });
    await user.click(trigger());
    expect(screen.getByRole('dialog', { name: 'ช่วงวันที่' })).toBeInTheDocument();
    rerender(<RecordingDatePicker value={value} now={now} onChange={vi.fn()} disabled />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger()).toBeDisabled();
  });
});
