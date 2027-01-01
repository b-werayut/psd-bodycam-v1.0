import type { ComponentType, ReactNode } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router-dom';

import { LoadingSkeleton } from '@/components/command-center/LoadingSkeleton';
import { AppStartupShell } from '@/components/layout/AppStartupShell';
import { LoginPageLoading } from '@/features/auth/LoginPageLayout';
import { MobileOnlyPage } from '@/features/auth/MobileOnlyPage';
import { RequireAuth } from '@/features/auth/RequireAuth';
import { RequirePermission } from '@/features/auth/RequirePermission';
import { useLanguage } from '@/i18n/useLanguage';
import { useAuthStore } from '@/stores/authStore';
import { NotFoundPage } from './NotFoundPage';
import { RouteErrorPage } from './RouteErrorPage';
import { ROUTE_ACCESS, type RouteAccess } from './routeAccess';

function RouteHydrationFallback() {
  const { t } = useLanguage();
  return <AppStartupShell label={t('common.loading')} />;
}

function PageLoading() {
  const { t } = useLanguage();
  return <LoadingSkeleton variant="page" loadingLabel={t('common.loading')} className="p-0" />;
}

function AuthenticatedLayout({ children }: { children: ReactNode }) {
  return (
    <RequireAuth>
      <WebRolesOnly>{children}</WebRolesOnly>
    </RequireAuth>
  );
}

function WebRolesOnly({ children }: { children: ReactNode }) {
  const mobileOnly = useAuthStore((state) => state.user?.roleCode === 'TEAM_LEADER');
  return mobileOnly ? <MobileOnlyPage /> : children;
}

function guardedLazy(
  path: keyof typeof ROUTE_ACCESS & string,
  load: () => Promise<ComponentType>,
): RouteObject {
  const access: RouteAccess = ROUTE_ACCESS[path];
  return {
    path,
    lazy: async () => {
      const Page = await load();
      return {
        Component: function GuardedPage() {
          return (
            <RequirePermission anyOf={access.anyOf} allOf={access.allOf}>
              <Page />
            </RequirePermission>
          );
        },
      };
    },
  };
}

export const appRoutes: RouteObject[] = [
  {
    path: '/login',
    HydrateFallback: LoginPageLoading,
    errorElement: <RouteErrorPage loading={<LoginPageLoading />} />,
    lazy: async () => {
      const { LoginPage } = await import('@/features/auth/LoginPage');
      return { Component: LoginPage };
    },
  },
  {
    path: '/',
    HydrateFallback: RouteHydrationFallback,
    errorElement: <RouteErrorPage loading={<RouteHydrationFallback />} />,
    lazy: async () => {
      const { AppLayout } = await import('@/components/AppLayout');
      return {
        Component: function Layout() {
          return (
            <AuthenticatedLayout>
              <AppLayout />
            </AuthenticatedLayout>
          );
        },
      };
    },
    children: [
      {
        errorElement: <RouteErrorPage nested loading={<PageLoading />} />,
        children: [
          {
            index: true,
            lazy: async () => {
              const { HomeRoute } = await import('@/features/auth/HomeRoute');
              return { Component: HomeRoute };
            },
          },
          guardedLazy('live-wall', async () => {
            const { LiveWallPage } = await import('@/features/streaming/LiveWallPage');
            return LiveWallPage;
          }),
          guardedLazy('evidence', async () => {
            const { EvidencePage } = await import('@/features/evidence/EvidencePage');
            return EvidencePage;
          }),
          guardedLazy('tracking', async () => {
            const { TrackingRoute } = await import('@/features/tracking/TrackingViews');
            return TrackingRoute;
          }),
          guardedLazy('tracking/history', async () => {
            const { HistoryPage } = await import('@/features/tracking-history/HistoryPage');
            return HistoryPage;
          }),
          guardedLazy('users', async () => {
            const { UsersPage } = await import('@/features/users/UsersPage');
            return UsersPage;
          }),
          guardedLazy('entra-users', async () => {
            const { EntraUsersPage } = await import('@/features/users/EntraUsersPage');
            return EntraUsersPage;
          }),
          guardedLazy('work-orders', async () => {
            const { WorkOrdersPage } = await import('@/features/work-orders/WorkOrdersPage');
            return WorkOrdersPage;
          }),
          guardedLazy('work-orders/:id', async () => {
            const { WorkOrderDetailPage } = await import('@/features/work-orders/WorkOrderDetailPage');
            return WorkOrderDetailPage;
          }),
          guardedLazy('devices', async () => {
            const { DevicesPage } = await import('@/features/devices/DevicesPage');
            return DevicesPage;
          }),
          guardedLazy('camera-guide', async () => {
            const { CameraGuidePage } = await import('@/features/camera-guide/CameraGuidePage');
            return CameraGuidePage;
          }),
          guardedLazy('notifications', async () => {
            const { AlertsPage } = await import('@/features/alerts/AlertsPage');
            return AlertsPage;
          }),
          guardedLazy('audit-logs', async () => {
            const { AuditLogsPage } = await import('@/features/audit/AuditLogsPage');
            return AuditLogsPage;
          }),
          guardedLazy('settings', async () => {
            const { SettingsPage } = await import('@/features/settings/SettingsPage');
            return SettingsPage;
          }),
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(appRoutes);
