import type { RouteObject } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { appRoutes } from './router';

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
vi.mock('@/features/alerts/AlertsPage', () => ({ AlertsPage: () => null }));
vi.mock('@/features/audit/AuditLogsPage', () => ({ AuditLogsPage: () => null }));
vi.mock('@/features/settings/SettingsPage', () => ({ SettingsPage: () => null }));

function flatten(routes: RouteObject[]): RouteObject[] {
  return routes.flatMap((route) => [route, ...flatten(route.children ?? [])]);
}

describe('appRoutes lazy loaders', () => {
  it('every lazy route resolves to a component', async () => {
    const lazyRoutes = flatten(appRoutes).filter((route) => typeof route.lazy === 'function');
    expect(lazyRoutes.map((route) => route.path ?? 'index')).toEqual([
      '/login',
      '/setup-password',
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
