import type { ComponentPropsWithoutRef } from 'react';

import psdDarkLogo from '@/assets/logo/psd-bwc-sidebar-spaced-dark.png';
import psdLightLogo from '@/assets/logo/psd-bwc-sidebar-spaced-light.png';
import { useTheme } from '@/theme/useTheme';

type ThemeLogoProps = Omit<ComponentPropsWithoutRef<'img'>, 'src'>;

export function ThemeLogo(props: ThemeLogoProps) {
  const { theme } = useTheme();

  return <img width={1500} height={572} {...props} src={theme === 'dark' ? psdDarkLogo : psdLightLogo} />;
}
