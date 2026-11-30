import { useCallback } from 'react';
import { useNavigate, type NavigateOptions, type To } from 'react-router-dom';

export function useAppNavigate(): (to: To, options?: NavigateOptions) => void {
  const navigate = useNavigate();
  return useCallback(
    (...args: [to: To, options?: NavigateOptions]) => {
      Promise.resolve(navigate(...args)).catch(() => undefined);
    },
    [navigate],
  );
}
