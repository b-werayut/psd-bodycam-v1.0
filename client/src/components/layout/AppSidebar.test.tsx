import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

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

function renderSidebar(props: AppSidebarProps, path = '/tracking') {
  const view = render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[path]}>
        <AppSidebar {...props} />
      </MemoryRouter>
    </LanguageProvider>,
  );
  return { ...view, nav: screen.getByRole('navigation', { name: th['navigation.label'] }) };
}

afterEach(() => {
  useAuthStore.setState({ accessToken: null, user: null });
});

describe('AppSidebar', () => {
  it('collapsed desktop shows icon links grouped, with titles, the active link highlighted and a small brand', () => {
    signIn(['dashboard:view', 'tracking:view', 'future:view']);
    const onNavigate = vi.fn();
    const { nav, container } = renderSidebar({ collapsed: true, onNavigate });

    expect(container.querySelector('aside')).toHaveClass('lg:w-[72px]');
    expect(screen.getByRole('img', { name: 'PSD Body worn camera' })).toHaveClass('max-h-7');
    expect(within(nav).queryAllByRole('button', { name: th['navigation.group.overview'] })).toHaveLength(0);

    const tracking = within(nav).getByRole('link', { name: th['navigation.tracking'] });
    const dashboard = within(nav).getByRole('link', { name: th['navigation.dashboard'] });
    expect(tracking).toHaveAttribute('title', th['navigation.tracking']);
    expect(tracking).toHaveClass('bg-sidebar-active');
    expect(tracking.querySelector('svg')).toHaveClass('text-sidebar-indicator');
    expect(dashboard).not.toHaveClass('bg-sidebar-active');
    expect(dashboard.querySelector('svg')).toHaveClass('text-sidebar-icon');

    const groupBlocks = nav.querySelectorAll(':scope > div');
    expect(groupBlocks).toHaveLength(3);
    expect(groupBlocks[0]).not.toHaveClass('mt-2');
    expect(groupBlocks[1]).toHaveClass('mt-2');

    const unavailable = within(nav).getByRole('button', {
      name: translate('th', 'navigation.itemUnavailable', { label: th['navigation.playback'] }),
    });
    expect(unavailable).toBeDisabled();
    expect(unavailable).toHaveAttribute('title', th['navigation.unavailable']);

    fireEvent.click(dashboard);
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it('expanded desktop shows the branched menu with wide labels', () => {
    signIn(['dashboard:view', 'tracking:view']);
    const { nav, container } = renderSidebar({ collapsed: false });
    expect(container.querySelector('aside')).toHaveClass('lg:w-[232px]');
    expect(screen.getByRole('img', { name: 'PSD Body worn camera' })).toHaveClass('max-h-9');
    expect(nav.querySelector('.branched-nav')).toHaveStyle({ '--bn-row': '40px' });
  });

  it('the drawer never collapses and uses taller rows', () => {
    signIn(['dashboard:view']);
    const { nav, container } = renderSidebar({ collapsed: true, variant: 'drawer' });
    const aside = container.querySelector('aside');
    expect(aside).toHaveAttribute('data-variant', 'drawer');
    expect(aside).not.toHaveClass('lg:w-[72px]');
    expect(nav.querySelector('.branched-nav')).toHaveStyle({ '--bn-row': '44px' });
  });

  it('renders an empty menu when nothing is visible', () => {
    signIn([]);
    const { nav } = renderSidebar({ collapsed: false });
    expect(nav).toBeEmptyDOMElement();
  });
});
