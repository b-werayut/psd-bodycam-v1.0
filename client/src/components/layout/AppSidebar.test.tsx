import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ThemeProvider } from '@/theme/ThemeProvider';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { th } from '@/i18n/locales/th';
import { translate } from '@/i18n/translate';
import { useAuthStore, type AuthUser } from '@/stores/authStore';
import { AppSidebar, type AppSidebarProps } from './AppSidebar';

vi.mock('@/app/nav', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/app/nav')>();
  const unrouted: import('@/app/nav').NavItem = {
    labelKey: 'navigation.playback',
    icon: actual.NAV_ITEMS[0].icon,
    group: 'system',
    permissions: ['future:view'],
  };
  const items = [...actual.NAV_ITEMS, unrouted];
  return {
    ...actual,
    NAV_ITEMS: items,
    visibleNavItems: (permissions: readonly string[] | undefined, roleCode?: AuthUser['roleCode']) =>
      items.filter((item) => actual.canSee(item, permissions, roleCode)),
  };
});

function signIn(permissions: string[]) {
  useAuthStore.setState({
    accessToken: 'token',
    user: {
      id: 'u1',
      username: 'op',
      firstName: 'A',
      lastName: 'B',
      email: null,
      roleCode: 'OPERATOR',
      roleName: 'OPERATOR',
      permissions,
    },
  });
}

function renderSidebar(props: AppSidebarProps = {}, path = '/tracking') {
  const view = render(
    <ThemeProvider>
      <LanguageProvider>
        <MemoryRouter initialEntries={[path]}>
          <AppSidebar {...props} />
        </MemoryRouter>
      </LanguageProvider>
    </ThemeProvider>,
  );
  return { ...view, nav: screen.getByRole('navigation', { name: th['navigation.label'] }) };
}

afterEach(() => {
  useAuthStore.setState({ accessToken: null, user: null });
});

describe('AppSidebar', () => {
  it('shows labelled links in permanent groups, highlights the active link and supports navigation', () => {
    signIn(['dashboard:view', 'tracking:view', 'future:view']);
    const onNavigate = vi.fn();
    const { nav } = renderSidebar({ onNavigate });

    expect(within(nav).getAllByRole('heading')).toHaveLength(3);
    expect(within(nav).queryByRole('button')).not.toBeInTheDocument();

    const tracking = within(nav).getByRole('link', { name: th['navigation.tracking'] });
    const dashboard = within(nav).getByRole('link', { name: th['navigation.dashboard'] });
    expect(tracking).toHaveAttribute('aria-current', 'page');
    expect(dashboard).not.toHaveAttribute('aria-current');

    const unavailable = within(nav).getByRole('link', {
      name: translate('th', 'navigation.itemUnavailable', { label: th['navigation.playback'] }),
    });
    expect(unavailable).toHaveAttribute('aria-disabled', 'true');
    expect(unavailable).toHaveAttribute('title', th['navigation.unavailable']);

    fireEvent.click(dashboard);
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it.each(['/tracking', '/', '/work-orders'])('shows the group logo and desktop navigation on %s', (path) => {
    signIn(['dashboard:view', 'tracking:view']);
    const { nav, container } = renderSidebar({}, path);
    expect(container.querySelector('aside')).toHaveClass('lg:w-[232px]');
    expect(container.querySelector('aside footer')).toHaveTextContent('© 2026 NetWorklink Co., Ltd.');
    expect(screen.getByRole('img', { name: 'PSD Body Worn Camera' })).toBeInTheDocument();
    expect(within(nav).getAllByRole('link')[0]).toHaveClass('min-h-10');
  });

  it('the drawer shows the full menu with touch-sized rows', () => {
    signIn(['dashboard:view']);
    const { nav, container } = renderSidebar({ variant: 'drawer' });
    const aside = container.querySelector('aside');
    expect(aside).toHaveAttribute('data-variant', 'drawer');
    expect(aside?.querySelector('footer')).toHaveTextContent('© 2026 NetWorklink Co., Ltd.');
    expect(aside).not.toHaveClass('lg:w-[72px]');
    expect(within(nav).getByRole('link')).toHaveClass('min-h-11');
  });

  it('renders an empty menu when nothing is visible', () => {
    signIn([]);
    const { nav } = renderSidebar();
    expect(nav).toBeEmptyDOMElement();
  });
});
