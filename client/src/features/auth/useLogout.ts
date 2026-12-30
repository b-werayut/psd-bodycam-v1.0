import { useCallback, useRef } from 'react';

import { actionToast } from '@/components/ui/action-toast';
import { stopOpenStreams } from '@/features/streaming/streamStops';
import { useLanguage } from '@/i18n/useLanguage';
import { resetRefreshState, waitForPendingRefresh } from '@/lib/apiClient';
import { resetQueryCache } from '@/lib/queryClient';
import { useAppNavigate } from '@/lib/useAppNavigate';
import { useAuthStore } from '@/stores/authStore';
import { authApi } from './auth.api';

export function useLogout(): () => void {
  const clear = useAuthStore((state) => state.clear);
  const navigate = useAppNavigate();
  const { t } = useLanguage();
  const loggingOut = useRef(false);

  return useCallback(() => {
    if (loggingOut.current) return;
    loggingOut.current = true;
    const token = useAuthStore.getState().accessToken;
    if (!token) {
      navigate('/login', { replace: true, state: { signedOut: true } });
      return;
    }

    const pendingRefresh = waitForPendingRefresh();

    stopOpenStreams();
    clear();
    resetRefreshState();
    resetQueryCache();
    navigate('/login', { replace: true, state: { signedOut: true } });

    void pendingRefresh
      .then(() => authApi.logout(token))
      .catch(() => {
        actionToast.error(t('header.logoutFailedTitle'), t('auth.logoutServerFailed'));
      });
  }, [clear, navigate, t]);
}
