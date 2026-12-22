import { fireEvent, render, screen } from '@testing-library/react';
import { LayoutDashboard, Map, Video } from 'lucide-react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { th } from '@/i18n/locales/th';
import { translate } from '@/i18n/translate';
import { SidebarNav, type SidebarGroup } from './SidebarNav';

const groups: SidebarGroup[] = [
  {
    id: 'overview',
    labelKey: 'navigation.group.overview',
    items: [{ labelKey: 'navigation.dashboard', icon: LayoutDashboard, group: 'overview', to: '/', permissions: [], end: true }],
  },
  {
    id: 'operations',
    labelKey: 'navigation.group.operations',
    items: [
      { labelKey: 'navigation.tracking', icon: Map, group: 'operations', to: '/tracking', permissions: [], end: true },
      { labelKey: 'navigation.playback', icon: Video, group: 'operations', permissions: [] },
    ],
  },
];

function renderNav(path: string, onNavigate = vi.fn()) {
  const view = render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[path]}>
        <SidebarNav groups={groups} onNavigate={onNavigate} />
      </MemoryRouter>
    </LanguageProvider>,
  );
  return view;
}

function head(labelKey: 'navigation.group.overview' | 'navigation.group.operations') {
  return screen.getByRole('heading', { name: th[labelKey] });
}

describe('SidebarNav', () => {
  it('renders an item without a route as a disabled link', () => {
    renderNav('/');
    const disabled = screen.getByRole('link', {
      name: translate('th', 'navigation.itemUnavailable', { label: th['navigation.playback'] }),
    });
    expect(disabled).toHaveAttribute('aria-disabled', 'true');
    expect(disabled).toHaveAttribute('title', th['navigation.unavailable']);
  });

  it('keeps menu groups visible and links focusable when their headings are clicked', () => {
    renderNav('/');
    const operations = head('navigation.group.operations');
    const tracking = screen.getByRole('link', { name: th['navigation.tracking'] });

    fireEvent.click(operations);
    expect(screen.queryByRole('button', { name: th['navigation.group.operations'] })).not.toBeInTheDocument();
    expect(operations).not.toHaveAttribute('aria-expanded');
    expect(tracking).toBeVisible();
    expect(tracking).not.toHaveAttribute('tabindex');
  });

  it('shows every group even when old preferences stored inactive groups as folded', () => {
    window.localStorage.setItem('bodycam.nav.folded', '["operations"]');
    renderNav('/');
    expect(head('navigation.group.operations')).toBeVisible();
    expect(screen.getByRole('link', { name: th['navigation.tracking'] })).toBeVisible();
  });

  it('moves the selected row when navigating between groups', () => {
    const onNavigate = vi.fn();
    renderNav('/tracking', onNavigate);
    const dashboard = screen.getByRole('link', { name: th['navigation.dashboard'] });
    const tracking = screen.getByRole('link', { name: th['navigation.tracking'] });
    expect(tracking).toHaveAttribute('aria-current', 'page');
    fireEvent.click(dashboard);
    expect(onNavigate).toHaveBeenCalledOnce();
    expect(dashboard).toHaveAttribute('aria-current', 'page');
    expect(tracking).not.toHaveAttribute('aria-current');
  });

  it('does not highlight a link outside the visible groups', () => {
    const { container } = renderNav('/settings');
    expect(container.querySelector('[aria-current]')).toBeNull();
  });
});
