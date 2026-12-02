import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { RealtimeProvider } from '@/providers/RealtimeProvider';
import { useLanguage } from '@/i18n/useLanguage';
import { actionToast } from '@/components/ui/action-toast';
import { useAuthStore } from '@/stores/authStore';
import { AlertRealtimeBridge } from '@/features/alerts/AlertRealtimeBridge';
import { usePermission } from '@/lib/usePermission';
import { AppHeader } from './layout/AppHeader';
import { AppSidebar } from './layout/AppSidebar';
import { PageTransition } from './motion/PageTransition';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

const FULL_BLEED_ROUTES = new Set(['/tracking', '/tracking/history', '/live-wall']);

function AppLayoutContent() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const isFullBleedRoute = FULL_BLEED_ROUTES.has(location.pathname);
  const { t } = useLanguage();
  const canViewAlerts = usePermission('alerts:view');

  useEffect(() => {
    setMobileNavigationOpen(false);
    mainRef.current?.focus({ preventScroll: true });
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
    <div className={cn(
      'operations-theme flex flex-col bg-background text-foreground lg:flex-row',
      isFullBleedRoute ? 'h-dvh overflow-hidden' : 'min-h-dvh',
    )}>
      <a
        href="#main-content"
        className="fixed left-3 top-3 z-50 -translate-y-20 rounded-lg bg-primary px-4 py-2 text-primary-foreground focus:translate-y-0"
      >
        {t('app.skipToMain')}
      </a>
      {canViewAlerts ? <AlertRealtimeBridge /> : null}
      <AppSidebar collapsed={collapsed} />
      <Dialog open={mobileNavigationOpen} onOpenChange={setMobileNavigationOpen}>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <AppHeader
            collapsed={collapsed}
            onToggleSidebar={() => setCollapsed((value) => !value)}
          />
          <main
            id="main-content"
            ref={mainRef}
            tabIndex={-1}
            className={cn(
              'app-page-content min-w-0 flex-1 outline-none',
              isFullBleedRoute
                ? 'flex min-h-0 flex-col overflow-hidden p-0 [&>*]:flex-1'
                : 'px-4 py-6 sm:px-6 sm:py-7 xl:px-8 xl:py-8',
            )}
          >
            <PageTransition transitionKey={location.pathname} className={isFullBleedRoute ? 'flex min-h-0 flex-1 flex-col' : undefined}>
              <Outlet />
            </PageTransition>
          </main>
        </div>
        <DialogContent variant="drawer" closeLabel={t('header.closeNavigation')}>
          <DialogHeader className="sr-only">
            <DialogTitle>{t('navigation.primary')}</DialogTitle>
          </DialogHeader>
          <AppSidebar
            collapsed={false}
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
