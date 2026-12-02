import { LogOut, Smartphone } from 'lucide-react';

import { ThemeLogo } from '@/components/ThemeLogo';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import prismGlassBackground from '@/assets/auth/prism-glass-background.webp';
import { useLanguage } from '@/i18n/useLanguage';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { useLogout } from './useLogout';

export function MobileOnlyPage() {
  const { t } = useLanguage();
  const logout = useLogout();
  useDocumentTitle(t('auth.mobileOnly.title'));

  return (
    <main className="auth-login-page operations-theme relative isolate grid min-h-dvh min-w-0 grid-rows-[auto_1fr] overflow-x-hidden overflow-y-auto px-5 text-foreground sm:px-6">
      <img
        src={prismGlassBackground}
        alt=""
        aria-hidden="true"
        className="auth-security-backdrop auth-security-backdrop--theme-responsive"
      />

      <div className="relative z-10 flex items-center justify-end">
        <div role="group" aria-label={t('auth.utilityControls')} className="auth-utility-dock">
          <div className="auth-utility-dock__language">
            <LanguageSwitcher surface="glass" />
          </div>
          <Separator orientation="vertical" className="auth-utility-dock__separator mx-0.5 h-6" />
          <div className="auth-utility-dock__theme">
            <ThemeToggle />
          </div>
        </div>
      </div>

      <div className="auth-login-stage relative z-10 flex min-h-0 min-w-0 items-center justify-center">
        <section
          aria-labelledby="mobile-only-title"
          className="auth-glass-panel auth-glass-panel--clear auth-login-card auth-login-card--premium auth-login-card--thin-glass min-w-0 w-full max-w-[430px] overflow-hidden rounded-2xl border backdrop-blur-2xl backdrop-saturate-150"
        >
          <div className="auth-login-card-body flex flex-col items-center gap-4 px-6 text-center sm:px-8">
            <span className="auth-login-brand mx-auto flex h-16 w-40 items-center justify-center p-3">
              <ThemeLogo alt="PSD" width={932} height={235} className="h-auto w-full object-contain" />
            </span>
            <span className="flex size-12 items-center justify-center rounded-full bg-muted text-foreground">
              <Smartphone aria-hidden="true" className="size-6" />
            </span>
            <h1 id="mobile-only-title" className="auth-login-title text-balance font-semibold">
              {t('auth.mobileOnly.title')}
            </h1>
            <p className="text-balance text-body text-muted-foreground">{t('auth.mobileOnly.description')}</p>
            <Button type="button" variant="outline" onClick={logout} className="min-h-11 w-full gap-2">
              <LogOut data-icon="inline-start" aria-hidden="true" />
              {t('auth.mobileOnly.logout')}
            </Button>
          </div>
        </section>
      </div>
    </main>
  );
}
