import { resetRefreshState } from '@/lib/apiClient';
import { resetQueryCache } from '@/lib/queryClient';
import { useAuthStore, type AuthNotice } from '@/stores/authStore';

export function signOutLocally(notice: AuthNotice): void {
  const { accessToken, user } = useAuthStore.getState();
  if (!accessToken) return;
  resetQueryCache();
  resetRefreshState();
  useAuthStore.getState().clear(user ? { ...notice, username: user.username } : notice);
}
