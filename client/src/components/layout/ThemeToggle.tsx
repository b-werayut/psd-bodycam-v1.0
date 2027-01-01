import { Moon, Sun } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';
import { useTheme } from '@/theme/useTheme';

export function ThemeToggle({ surface = 'default' }: { surface?: 'default' | 'glass' } = {}) {
  const { t } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const dark = theme === 'dark';
  const label = t(dark ? 'theme.switchToLight' : 'theme.switchToDark');
  const iconSize = surface === 'glass' ? 'size-4' : 'size-[18px]';

  return (
    <Button
      type="button"
      variant={surface === 'glass' ? 'secondary' : 'ghost'}
      size="icon"
      aria-label={label}
      data-tooltip={undefined}
      onClick={toggleTheme}
      className={cn('shrink-0', surface === 'glass' && 'rounded-full')}
    >
      {dark ? (
        <Moon aria-hidden="true" className={iconSize} strokeWidth={1.5} />
      ) : (
        <Sun aria-hidden="true" className={iconSize} strokeWidth={1.5} />
      )}
    </Button>
  );
}
