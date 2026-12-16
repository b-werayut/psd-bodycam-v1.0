import { useCallback } from 'react';
import { useNavigate, type NavigateOptions, type To } from 'react-router-dom';

export function useAppNavigate(): (to: To, options?: NavigateOptions) => void {
  const navigate = useNavigate();
  return useCallback(
    (to: To, options?: NavigateOptions) => {
      const pathname = typeof to === 'string' ? to.split(/[?#]/, 1)[0] : to.pathname;
      Promise.resolve(navigate(to, { viewTransition: pathname !== '/login', ...options })).catch(() => undefined);
    },
    [navigate],
  );
}
