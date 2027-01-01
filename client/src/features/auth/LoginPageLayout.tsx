import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

import prismGlassBackground from '@/assets/auth/prism-glass-background.webp';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { Separator } from '@/components/ui/separator';
import { useLanguage } from '@/i18n/useLanguage';

export function LoginPageLayout({ children }: { children: ReactNode }) {
  const { t } = useLanguage();

  return (
    <main className="auth-login-page operations-theme relative isolate grid min-h-dvh min-w-0 grid-rows-[auto_1fr] overflow-x-hidden overflow-y-auto px-5 text-foreground sm:px-6">
      <img
        data-slot="auth-security-backdrop"
        data-visual="prism-glass"
        src={prismGlassBackground}
        alt=""
        aria-hidden="true"
        className="auth-security-backdrop auth-security-backdrop--theme-responsive"
      />

      <div className="relative z-10 flex items-center justify-end">
        <div
          role="group"
          aria-label={t('auth.utilityControls')}
          data-slot="auth-utility-dock"
          className="auth-utility-dock"
        >
          <div className="auth-utility-dock__language">
            <LanguageSwitcher surface="glass" />
          </div>
          <Separator orientation="vertical" className="auth-utility-dock__separator mx-0.5 h-6" />
          <div className="auth-utility-dock__theme">
            <ThemeToggle surface="glass" />
          </div>
        </div>
      </div>

      <div className="auth-login-stage relative z-10 flex min-h-0 min-w-0 items-center justify-center">
        {children}
      </div>
    </main>
  );
}

export function LoginPageLoading({ label }: { label?: string }) {
  const { t } = useLanguage();
  const loadingLabel = label ?? t('auth.preparing');

  return (
    <LoginPageLayout>
      <div role="status" aria-label={loadingLabel} aria-busy="true">
        <div className="auth-login-loading flex items-center gap-2 text-caption text-muted-foreground">
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          <span>{loadingLabel}</span>
        </div>
      </div>
    </LoginPageLayout>
  );
}
