import { render, screen, waitFor } from '@testing-library/react';
import { Outlet, RouterProvider, createMemoryRouter, type RouteObject } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { th } from '@/i18n/locales/th';
import { shouldReloadForUpdate } from '@/lib/appUpdate';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { appRoutes } from './router';

vi.mock('@/lib/appUpdate', () => ({ shouldReloadForUpdate: vi.fn(() => Promise.resolve(false)) }));
vi.mock('@/features/auth/LoginPage', () => ({ LoginPage: () => null }));
vi.mock('@/components/AppLayout', () => ({ AppLayout: () => null }));
vi.mock('@/features/auth/HomeRoute', () => ({ HomeRoute: () => null }));
vi.mock('@/features/streaming/LiveWallPage', () => ({ LiveWallPage: () => null }));
vi.mock('@/features/evidence/EvidencePage', () => ({ EvidencePage: () => null }));
vi.mock('@/features/tracking/TrackingViews', () => ({ TrackingRoute: () => null }));
vi.mock('@/features/tracking-history/HistoryPage', () => ({ HistoryPage: () => null }));
vi.mock('@/features/users/UsersPage', () => ({ UsersPage: () => null }));
vi.mock('@/features/users/EntraUsersPage', () => ({ EntraUsersPage: () => null }));
vi.mock('@/features/work-orders/WorkOrdersPage', () => ({ WorkOrdersPage: () => null }));
vi.mock('@/features/work-orders/WorkOrderDetailPage', () => ({ WorkOrderDetailPage: () => null }));
vi.mock('@/features/camera-guide/CameraGuidePage', () => ({ CameraGuidePage: () => null }));
vi.mock('@/features/alerts/AlertsPage', () => ({ AlertsPage: () => null }));
vi.mock('@/features/audit/AuditLogsPage', () => ({ AuditLogsPage: () => null }));
vi.mock('@/features/settings/SettingsPage', () => ({ SettingsPage: () => null }));

function flatten(routes: RouteObject[]): RouteObject[] {
  return routes.flatMap((route) => [route, ...flatten(route.children ?? [])]);
}

const pageRoutes = appRoutes.find((route) => route.path === '/')?.children ?? [];
const pagePaths = flatten(pageRoutes)
  .filter((route) => typeof route.lazy === 'function')
  .map((route) => `/${route.path ?? ''}`);

function withoutPageCode(routes: RouteObject[]): RouteObject[] {
  return routes.map((route) => ({
    ...route,
    ...(route.lazy ? { lazy: () => Promise.reject(new Error('page code is missing')) } : {}),
    ...(route.children ? { children: withoutPageCode(route.children) } : {}),
  }) as RouteObject);
}

function openWithoutPageCode(path: string) {
  const router = createMemoryRouter(withoutPageCode(appRoutes), { initialEntries: [path] });
  render(<LanguageProvider><ThemeProvider><RouterProvider router={router} /></ThemeProvider></LanguageProvider>);
}

describe('a page whose code cannot be loaded', () => {
  beforeEach(() => {
    vi.mocked(shouldReloadForUpdate).mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it.each(['/login', '/'])('%s shows the route error on a page of its own when nothing around it can be loaded', async (path) => {
    openWithoutPageCode(path);
    const title = await screen.findByText(th['common.routeError.title']);
    expect(screen.getByRole('main')).toContainElement(title);
  });

  it.each([
    ['/login', th['auth.preparing']],
    ['/', th['common.loading']],
  ])('%s shows its usual loading view while it looks for a newer version', async (path, loading) => {
    vi.mocked(shouldReloadForUpdate).mockReturnValueOnce(new Promise(() => undefined));
    openWithoutPageCode(path);
    await waitFor(() => expect(shouldReloadForUpdate).toHaveBeenCalled());
    expect(screen.getByRole('status', { name: loading })).toBeInTheDocument();
    expect(screen.queryByText(th['common.routeError.title'])).not.toBeInTheDocument();
  });

  it.each(pagePaths)('%s shows the route error inside the shell, not an empty area', async (path) => {
    const router = createMemoryRouter(
      [{ path: '/', element: <main><Outlet /></main>, HydrateFallback: () => null, children: withoutPageCode(pageRoutes) }],
      { initialEntries: [path] },
    );
    render(<LanguageProvider><RouterProvider router={router} /></LanguageProvider>);
    const title = await screen.findByText(th['common.routeError.title']);
    expect(screen.getByRole('main')).toContainElement(title);
  });
});

describe('appRoutes lazy loaders', () => {
  it('every lazy route resolves to a component', async () => {
    const lazyRoutes = flatten(appRoutes).filter((route) => typeof route.lazy === 'function');
    expect(lazyRoutes.map((route) => route.path ?? 'index')).toEqual([
      '/login',
      '/',
      'index',
      'live-wall',
      'evidence',
      'tracking',
      'tracking/history',
      'users',
      'entra-users',
      'work-orders',
      'work-orders/:id',
      'devices',
      'camera-guide',
      'notifications',
      'audit-logs',
      'settings',
    ]);

    for (const route of lazyRoutes) {
      const load = route.lazy as () => Promise<{ Component?: unknown }>;
      const loaded = await load();
      expect(typeof loaded.Component).toBe('function');
    }
  });
});
