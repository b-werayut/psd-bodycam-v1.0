import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, onTestFinished } from 'vitest';

import { NAV_ITEMS } from '@/app/nav';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { th } from '@/i18n/locales/th';
import { Breadcrumb } from './Breadcrumb';

function renderAt(path: string) {
  render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[path]}>
        <Breadcrumb />
      </MemoryRouter>
    </LanguageProvider>,
  );
  return screen.getByRole('navigation', { name: th['breadcrumb.label'] });
}

describe('Breadcrumb', () => {
  it('shows only home as the current page on an unknown path', () => {
    const nav = renderAt('/nowhere');
    expect(within(nav).getAllByRole('listitem')).toHaveLength(1);
    expect(within(nav).getByText(th['breadcrumb.home'])).toHaveAttribute('aria-current', 'page');
    expect(within(nav).queryByRole('link')).toBeNull();
  });

  it('links home and marks the matching menu item as current', () => {
    const nav = renderAt('/work-orders/42');
    expect(within(nav).getByRole('link', { name: th['breadcrumb.home'] })).toHaveAttribute('href', '/');
    expect(within(nav).getByText(th['navigation.workOrders'])).toHaveAttribute('aria-current', 'page');
  });

  it('picks the longest matching menu path', () => {
    const nav = renderAt('/tracking/history');
    expect(within(nav).getByText(th['navigation.trackingHistory'])).toHaveAttribute('aria-current', 'page');
    expect(within(nav).queryByText(th['navigation.tracking'])).toBeNull();
  });

  it('prefers the longer menu path when a parent path also covers the page', () => {
    const tracking = NAV_ITEMS.find((item) => item.to === '/tracking')!;
    tracking.end = false;
    onTestFinished(() => { tracking.end = true; });
    const nav = renderAt('/tracking/history');
    expect(within(nav).getByText(th['navigation.trackingHistory'])).toHaveAttribute('aria-current', 'page');
    expect(within(nav).queryByText(th['navigation.tracking'])).toBeNull();
  });
});
