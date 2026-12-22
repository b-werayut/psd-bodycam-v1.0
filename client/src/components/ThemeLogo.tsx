import type { ComponentPropsWithoutRef } from 'react';

import psdDarkLogo from '@/assets/logo/psd-bwc-logo-dark.webp';
import psdLightLogo from '@/assets/logo/psd-bwc-logo-light.webp';
import { useTheme } from '@/theme/useTheme';

type ThemeLogoProps = Omit<ComponentPropsWithoutRef<'img'>, 'src'>;

export function ThemeLogo(props: ThemeLogoProps) {
  const { theme } = useTheme();

  return <img width={960} height={336} {...props} src={theme === 'dark' ? psdDarkLogo : psdLightLogo} />;
}
