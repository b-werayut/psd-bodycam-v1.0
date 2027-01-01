import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { RealtimeProvider } from '@/providers/RealtimeProvider';
import { useLanguage } from '@/i18n/useLanguage';
import { actionToast } from '@/components/ui/action-toast';
import { useAuthStore } from '@/stores/authStore';
import { AlertRealtimeBridge } from '@/features/alerts/AlertRealtimeBridge';
import { UsersRealtimeBridge } from '@/features/users/UsersRealtimeBridge';
import { usePermission } from '@/lib/usePermission';
import { AppHeader } from './layout/AppHeader';
import { AppSidebar } from './layout/AppSidebar';
import { ConnectionNotice } from './layout/ConnectionNotice';
import { PageTransition } from './motion/PageTransition';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from './ui/dialog';

const FULL_BLEED_ROUTES = new Set(['/tracking', '/tracking/history', '/live-wall', '/evidence', '/camera-guide']);

function AppLayoutContent() {
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const isFullBleedRoute = FULL_BLEED_ROUTES.has(location.pathname);
  const { t } = useLanguage();
  const canViewAlerts = usePermission('alerts:view');
  const canViewUsers = usePermission(['users:read', 'users:manage'], 'any');

  useEffect(() => {
    setMobileNavigationOpen(false);
    const main = mainRef.current;
    main?.scrollTo({ top: 0 });
    main?.focus({ preventScroll: true });
  }, [location.pathname]);

  const notice = useAuthStore((state) => state.notice);
  const signedIn = Boolean(useAuthStore((state) => state.accessToken));
  const consumeNotice = useAuthStore((state) => state.consumeNotice);
  useEffect(() => {
    if (!notice || !signedIn) return;
    const taken = consumeNotice();
    if (taken) actionToast.error(t(taken.key, taken.params));
  }, [notice, signedIn, consumeNotice, t]);

  return (
    <div className="operations-theme app-shell flex flex-col bg-background text-foreground lg:flex-row">
      <a
        href="#main-content"
        className="fixed left-3 top-3 z-50 -translate-y-20 rounded-lg bg-primary px-4 py-2 text-primary-foreground focus:translate-y-0 [@media(pointer:coarse)]:py-3"
      >
        {t('app.skipToMain')}
      </a>
      {canViewAlerts ? <AlertRealtimeBridge /> : null}
      {canViewUsers ? <UsersRealtimeBridge /> : null}
      <AppSidebar />
      <Dialog open={mobileNavigationOpen} onOpenChange={setMobileNavigationOpen}>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <AppHeader />
          <ConnectionNotice />
          <main
            id="main-content"
            ref={mainRef}
            tabIndex={-1}
            className={cn(
              'app-page-content relative min-h-0 min-w-0 flex-1 outline-none',
              isFullBleedRoute
                ? 'flex flex-col overflow-hidden p-0 [&>*]:flex-1'
                : 'overflow-y-auto px-4 py-4 sm:px-5 lg:py-5 xl:px-6',
            )}
          >
            <PageTransition transitionKey={location.pathname} className={isFullBleedRoute ? 'flex min-h-0 flex-1 flex-col' : 'flex h-auto min-h-full flex-col'}>
              <Outlet />
            </PageTransition>
          </main>
        </div>
        <DialogContent variant="drawer" closeLabel={t('header.closeNavigation')}>
          <DialogTitle className="sr-only">{t('navigation.primary')}</DialogTitle>
          <AppSidebar
            variant="drawer"
            onNavigate={() => setMobileNavigationOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function AppLayout() {
  return (
    <RealtimeProvider>
      <AppLayoutContent />
    </RealtimeProvider>
  );
}
