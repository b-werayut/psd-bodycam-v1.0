import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import { AppStartupShell } from '@/components/layout/AppStartupShell';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/i18n/useLanguage';
import { refreshSession } from '@/lib/apiClient';
import { useAuthStore } from '@/stores/authStore';
import { isReturningFromAzure } from './loginOptions';

type BootState = 'checking' | 'done' | 'unreachable';

export function RequireAuth({ children }: { children: ReactNode }) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const userId = useAuthStore((s) => s.user?.id);
  const signedOut = useAuthStore((s) => s.signedOut);
  const [boot, setBoot] = useState<BootState>(accessToken || signedOut ? 'done' : 'checking');
  const alive = useRef(true);
  const loc = useLocation();
  const { t } = useLanguage();

  const returningFromAzure = isReturningFromAzure(loc);

  const restore = useCallback(() => {
    setBoot('checking');
    void refreshSession()
      .then(
        (outcome): BootState => (outcome.kind === 'unreachable' ? 'unreachable' : 'done'),
        (): BootState => 'unreachable',
      )
      .then((next) => {
        if (alive.current) setBoot(next);
      });
  }, []);

  useEffect(() => {
    alive.current = true;
    if (boot === 'checking' && !returningFromAzure) restore();
    return () => {
      alive.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!accessToken && !returningFromAzure && boot === 'checking') {
    return <AppStartupShell label={t('auth.loadingSession')} />;
  }
  if (!accessToken && !returningFromAzure && boot === 'unreachable') {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center p-6">
        <Alert variant="destructive" feedbackScope="page">
          <AlertCircle aria-hidden="true" />
          <div>
            <AlertTitle>{t('auth.bootUnreachable.title')}</AlertTitle>
            <AlertDescription>{t('auth.bootUnreachable.description')}</AlertDescription>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3 min-h-11"
              onClick={restore}
            >
              {t('common.retry')}
            </Button>
          </div>
        </Alert>
      </main>
    );
  }
  if (!accessToken) {
    return (
      <Navigate
        to={
          returningFromAzure
            ? { pathname: '/login', hash: loc.hash, search: loc.search }
            : { pathname: '/login' }
        }
        state={signedOut ? { signedOut } : undefined}
        replace
      />
    );
  }
  return <Fragment key={userId}>{children}</Fragment>;
}
