import type { StatusTone } from '@/components/command-center';
import type { TranslationKey } from '@/i18n/locales/th';
import type { PasswordSetupView } from './users.api';

export type PasswordSetupBadge = {
  tone: Extract<StatusTone, 'warning' | 'destructive'>;
  key: TranslationKey;
  at: string | null;
};

export function passwordSetupBadge(view: PasswordSetupView | null): PasswordSetupBadge | null {
  if (view?.state === 'pending') return { tone: 'warning', key: 'users.setup.pending', at: view.expiresAt };
  if (view?.state === 'expired') return { tone: 'destructive', key: 'users.setup.expired', at: view.expiresAt };
  return null;
}
