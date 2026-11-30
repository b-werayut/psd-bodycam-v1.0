import { Navigate } from 'react-router-dom';

import { visibleNavItems } from '@/app/nav';
import { ROUTE_ACCESS, canEnter } from '@/app/routeAccess';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { useAuthStore } from '@/stores/authStore';
import { RequirePermission } from './RequirePermission';

export function HomeRoute() {
  const user = useAuthStore((s) => s.user);

  if (canEnter(ROUTE_ACCESS[''], user?.permissions, user?.roleCode)) {
    return <DashboardPage />;
  }

  const fallback = visibleNavItems(user?.permissions, user?.roleCode).find(
    (item) => item.to && item.to !== '/',
  );
  if (fallback?.to) return <Navigate to={fallback.to} replace />;

  return <RequirePermission anyOf={ROUTE_ACCESS[''].anyOf}>{null}</RequirePermission>;
}
