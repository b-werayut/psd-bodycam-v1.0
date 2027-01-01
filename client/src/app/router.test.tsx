import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { authApi } from '@/features/auth/auth.api';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import type { TranslationKey } from '@/i18n/locales/th';
import { translate } from '@/i18n/translate';
import { refreshSession } from '@/lib/apiClient';
import { useAuthStore, type AuthUser } from '@/stores/authStore';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { appRoutes } from './router';

vi.mock('@/lib/apiClient', () => ({
  refreshSession: vi.fn(),
  refreshToken: vi.fn(() => Promise.resolve(null)),
  resetRefreshState: vi.fn(),
  waitForPendingRefresh: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/features/auth/auth.api', () => ({
  authApi: {
    config: vi.fn(() => new Promise(() => {})),
    login: vi.fn(),
    loginWithAzure: vi.fn(),
    logout: vi.fn(),
  },
}));

vi.mock('@/features/dashboard/DashboardPage', () => ({
  DashboardPage: () => <h1>{translate('th', 'dashboard.title')}</h1>,
}));

vi.mock('@/features/tracking/TrackingViews', () => ({
  TrackingRoute: () => <h1>{translate('th', 'navigation.tracking')}</h1>,
}));

vi.mock('@/features/tracking-history/HistoryPage', () => ({
  HistoryPage: () => <h1>{translate('th', 'navigation.trackingHistory')}</h1>,
}));

vi.mock('@/features/alerts/alerts.api', () => ({
  alertsApi: {
    list: vi.fn(() => new Promise(() => {})),
    counts: vi.fn(() => new Promise(() => {})),
    acknowledge: vi.fn(),
    resolve: vi.fn(),
  },
}));

vi.mock('@/features/devices/DevicesPage', () => {
  throw new Error('page code is missing');
});

vi.mock('@/features/settings/SettingsPage', () => ({
  SettingsPage: () => {
    throw new Error('render failed');
  },
}));

function signIn(permissions: string[], roleCode: AuthUser['roleCode'] = 'OPERATOR') {
  useAuthStore.setState({
    accessToken: 'token',
    user: {
      id: 'u1',
      username: 'op',
      firstName: 'สมชาย', lastName: 'ใจดี',
      email: null,
      roleCode,
      roleName: roleCode,
      permissions,
    },
  });
}

function renderAt(...history: string[]) {
  const router = createMemoryRouter(appRoutes, { initialEntries: history });
  render(
    <LanguageProvider>
      <ThemeProvider>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </ThemeProvider>
    </LanguageProvider>,
  );
  return router;
}

const t = (key: TranslationKey) => translate('th', key);

describe('router', () => {
  beforeEach(() => {
    vi.mocked(refreshSession).mockReset().mockResolvedValue({ kind: 'unauthenticated' });
  });
  afterEach(() => {
    useAuthStore.setState(useAuthStore.getInitialState());
  });

  it('renders the 404 page for an unknown authenticated path', async () => {
    signIn(['dashboard:view']);
    renderAt('/nope');
    expect(await screen.findByText(t('common.notFound.title'))).toBeInTheDocument();
  });

  it.each(['/departments', '/employees'])('removed page %s is a 404 even with org:read', async (path) => {
    signIn(['org:read']);
    renderAt(path);
    expect(await screen.findByText(t('common.notFound.title'))).toBeInTheDocument();
  });

  it.each(['/', '/work-orders', '/camera-guide'])('team leader sees the mobile-only page on %s', async (path) => {
    signIn(['work-orders:read', 'booking:read', 'devices:read', 'streaming:view-live', 'notifications:read'], 'TEAM_LEADER');
    renderAt(path);
    expect(await screen.findByRole('heading', { level: 1, name: t('auth.mobileOnly.title') })).toBeInTheDocument();
    expect(screen.getByText(t('auth.mobileOnly.description'))).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('banner')).toBeNull();
  });

  it('returns 404 for the removed standalone setup password page', async () => {
    signIn(['dashboard:view']);
    renderAt('/setup-password');
    expect(await screen.findByText(t('common.notFound.title'))).toBeInTheDocument();
  });

  it('redirects unauthenticated users to the login page', async () => {
    renderAt('/users');
    expect(await screen.findByRole('status', { name: t('auth.preparing') })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveClass('auth-login-page');
  });

  describe('signing out while the server is still ending the session', () => {
    beforeEach(() => {
      vi.mocked(authApi.logout).mockReturnValue(new Promise(() => {}));
      vi.mocked(refreshSession).mockImplementation(async () => {
        signIn(['dashboard:view', 'tracking:view']);
        return { kind: 'ok', token: 'token' };
      });
      signIn(['dashboard:view', 'tracking:view']);
    });

    const signOut = async () => {
      await userEvent.click(await screen.findByRole('button', { name: /^เมนูผู้ใช้/ }));
      await userEvent.click(await screen.findByRole('menuitem', { name: t('header.logout') }));
      expect(await screen.findByRole('status', { name: t('auth.preparing') })).toBeInTheDocument();
    };

    it('stays on the login page', async () => {
      const router = renderAt('/');
      await signOut();

      expect(router.state.location.pathname).toBe('/login');
      expect(refreshSession).not.toHaveBeenCalled();
      expect(useAuthStore.getState().accessToken).toBeNull();
    });

    it('the Back button leads to the login page again, not into the app', async () => {
      const router = renderAt('/', '/tracking');
      await signOut();
      const visited: string[] = [];
      router.subscribe(({ location }) => visited.push(location.pathname));

      await act(() => router.navigate(-1));

      await waitFor(() => expect(visited).toContain('/'));
      await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
      expect(refreshSession).not.toHaveBeenCalled();
      expect(useAuthStore.getState().accessToken).toBeNull();
    });
  });

  it('uses the login background while the login route module is still loading', () => {
    const routes = appRoutes.map((route) => route.path === '/login'
      ? { ...route, lazy: () => new Promise<never>(() => {}) }
      : route);
    const router = createMemoryRouter(routes, { initialEntries: ['/login'] });
    const { container } = render(
      <LanguageProvider>
        <ThemeProvider>
          <RouterProvider router={router} />
        </ThemeProvider>
      </LanguageProvider>,
    );

    expect(screen.getByRole('main')).toHaveClass('auth-login-page');
    expect(screen.getByRole('status', { name: t('auth.preparing') })).toBeInTheDocument();
    expect(container.querySelector('[data-loading-layout]')).toBeNull();
  });

  it('shows the dashboard on home with dashboard:view', async () => {
    signIn(['dashboard:view']);
    renderAt('/');
    expect(await screen.findByRole('heading', { name: t('dashboard.title') })).toBeInTheDocument();
  });

  it('home falls back to the first visible routed item without dashboard:view', async () => {
    signIn(['users:read']);
    renderAt('/');
    expect(
      await screen.findByRole('heading', { name: t('navigation.users') }),
    ).toBeInTheDocument();
  });

  it('guards routes with the access map', async () => {
    signIn(['dashboard:view']);
    renderAt('/settings');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('a page that throws shows the route error inside the shell with a single main landmark', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    signIn([], 'SUPER_ADMIN');
    renderAt('/settings');

    const title = await screen.findByText(t('common.routeError.title'));
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('main')).toContainElement(title);
    consoleError.mockRestore();
  });

  it('a page whose code went away with an update opens in the newer version', async () => {
    const realLocation = window.location;
    const reload = vi.fn();
    const running = document.createElement('script');
    running.type = 'module';
    running.setAttribute('src', '/assets/index-running.js');
    document.head.append(running);
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, reload } });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(performance, 'now').mockReturnValue(60_000);
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('<script type="module" src="/assets/index-newer.js"></script>'))));
    try {
      signIn([], 'SUPER_ADMIN');
      renderAt('/devices');
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
      expect(screen.queryByText(t('common.routeError.title'))).not.toBeInTheDocument();
    } finally {
      running.remove();
      Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  it('allows a guarded route with permission', async () => {
    signIn(['users:read']);
    renderAt('/users');
    expect(await screen.findByRole('heading', { name: t('navigation.users') })).toBeInTheDocument();
  });

  it('renders the Entra users page with users:manage', async () => {
    signIn(['users:read', 'users:manage']);
    renderAt('/entra-users');
    expect(
      await screen.findByRole('heading', { level: 1, name: t('navigation.entraUsers') }),
    ).toBeInTheDocument();
  });

  it('/tracking needs tracking:view', async () => {
    signIn(['dashboard:view']);
    renderAt('/tracking');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: t('navigation.tracking') })).not.toBeInTheDocument();
  });

  it('/tracking/history needs tracking:history', async () => {
    signIn(['tracking:view']);
    renderAt('/tracking/history');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: t('navigation.trackingHistory') })).not.toBeInTheDocument();
  });

  it('renders the alerts page on /notifications with alerts:view', async () => {
    signIn(['alerts:view']);
    renderAt('/notifications');
    expect(
      await screen.findByRole('heading', { level: 1, name: t('alerts.title') }),
    ).toBeInTheDocument();
  });

  it('denies /notifications without alerts:view', async () => {
    signIn(['notifications:read']);
    renderAt('/notifications');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 1, name: t('alerts.title') }),
    ).not.toBeInTheDocument();
  });

  it('denies the Entra users page without users:manage', async () => {
    signIn(['users:read']);
    renderAt('/entra-users');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 1, name: t('navigation.entraUsers') }),
    ).not.toBeInTheDocument();
  });
});
