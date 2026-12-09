import { useEffect, useState } from 'react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';

const MOBILE_QUERY = '(max-width: 639px)';

const DESKTOP_OFFSET = { top: 'calc(3.5rem + 12px)', right: 16, bottom: 16, left: 16 };

export function Toaster({ position, swipeDirections, style, ...props }: ToasterProps) {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.(MOBILE_QUERY).matches === true,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const mediaQuery = window.matchMedia(MOBILE_QUERY);
    const updatePosition = (event: MediaQueryListEvent) => setIsMobile(event.matches);
    setIsMobile(mediaQuery.matches);
    mediaQuery.addEventListener('change', updatePosition);
    return () => mediaQuery.removeEventListener('change', updatePosition);
  }, []);

  return (
    <Sonner
      className="!font-sans"
      style={{ ...{ '--width': '24rem' }, ...style }}
      gap={8}
      mobileOffset={12}
      offset={DESKTOP_OFFSET}
      position={position ?? (isMobile ? 'bottom-center' : 'top-right')}
      swipeDirections={swipeDirections ?? (isMobile ? ['bottom'] : ['right'])}
      visibleToasts={4}
      {...props}
    />
  );
}
