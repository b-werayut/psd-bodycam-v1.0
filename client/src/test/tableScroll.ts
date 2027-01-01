import { vi } from 'vitest';

export function watchTableScroll(table: HTMLElement) {
  const region = table.closest<HTMLElement>('[data-slot="horizontal-scroll-viewport"]');
  if (!region) throw new Error('The table is not inside a scroll region');
  const scrollTo = vi.fn();
  region.scrollTo = scrollTo;
  return scrollTo;
}
