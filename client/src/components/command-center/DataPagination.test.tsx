import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { DataPagination } from './DataPagination';

function renderPagination(page: number, pageCount: number, onPageChange = vi.fn(), disabled?: boolean) {
  render(
    <LanguageProvider>
      <DataPagination
        page={page}
        pageCount={pageCount}
        label="ใบงาน"
        onPageChange={onPageChange}
        disabled={disabled}
      />
    </LanguageProvider>,
  );
  return onPageChange;
}

function pageLabels() {
  return screen
    .getAllByRole('button', { name: /^ไปหน้า \d+ ของใบงาน$/ })
    .map((button) => button.textContent);
}

describe('DataPagination', () => {
  it('shows every page when there are at most seven and labels the navigation', () => {
    renderPagination(2, 3);
    expect(screen.getByRole('navigation', { name: 'เลขหน้าของใบงาน' })).toBeInTheDocument();
    expect(pageLabels()).toEqual(['1', '2', '3']);
    expect(screen.getByRole('button', { name: 'ไปหน้า 2 ของใบงาน' })).toHaveAttribute('aria-current', 'page');
  });

  it('names every page button without opening a hint', () => {
    renderPagination(2, 3);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(7);
    for (const button of buttons) {
      expect(button).toHaveAccessibleName(/ของใบงาน$/);
      expect(button).not.toHaveAttribute('data-tooltip');
    }
  });

  it('treats an invalid page as the first page', () => {
    renderPagination(0, 3);
    expect(screen.getByRole('button', { name: 'ไปหน้า 1 ของใบงาน' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'ไปหน้าแรกของใบงาน' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'ไปหน้าก่อนหน้าของใบงาน' })).toBeDisabled();
  });

  it('puts a gap before the last page near the start', () => {
    renderPagination(1, 10);
    expect(pageLabels()).toEqual(['1', '2', '3', '4', '5', '10']);
  });

  it('puts a gap after the first page near the end', () => {
    renderPagination(10, 10);
    expect(pageLabels()).toEqual(['1', '6', '7', '8', '9', '10']);
    expect(screen.getByRole('button', { name: 'ไปหน้าถัดไปของใบงาน' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'ไปหน้าสุดท้ายของใบงาน' })).toBeDisabled();
  });

  it('puts gaps on both sides in the middle and moves with every control', async () => {
    const onPageChange = renderPagination(5, 10);
    expect(pageLabels()).toEqual(['1', '4', '5', '6', '10']);

    await userEvent.click(screen.getByRole('button', { name: 'ไปหน้าแรกของใบงาน' }));
    await userEvent.click(screen.getByRole('button', { name: 'ไปหน้าก่อนหน้าของใบงาน' }));
    await userEvent.click(screen.getByRole('button', { name: 'ไปหน้า 6 ของใบงาน' }));
    await userEvent.click(screen.getByRole('button', { name: 'ไปหน้าถัดไปของใบงาน' }));
    await userEvent.click(screen.getByRole('button', { name: 'ไปหน้าสุดท้ายของใบงาน' }));

    expect(onPageChange.mock.calls.map(([page]) => page)).toEqual([1, 4, 6, 6, 10]);
  });

  it('disables every control while disabled', () => {
    renderPagination(5, 10, vi.fn(), true);
    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled();
  });
});
