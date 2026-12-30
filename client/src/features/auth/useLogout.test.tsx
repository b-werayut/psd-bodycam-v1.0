import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { actionToast } from '@/components/ui/action-toast';
import { th } from '@/i18n/locales/th';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { resetRefreshState, waitForPendingRefresh } from '@/lib/apiClient';
import { resetQueryCache } from '@/lib/queryClient';
import { useAppNavigate } from '@/lib/useAppNavigate';
import { signIn, signOut } from '@/test/renderPage';
import { stopOpenStreams } from '@/features/streaming/streamStops';
import { useAuthStore } from '@/stores/authStore';
import { authApi } from './auth.api';
import { useLogout } from './useLogout';

vi.mock('@/lib/apiClient', () => ({
  resetRefreshState: vi.fn(),
  waitForPendingRefresh: vi.fn(),
}));
vi.mock('@/lib/queryClient', () => ({ resetQueryCache: vi.fn() }));
vi.mock('@/lib/useAppNavigate', () => ({ useAppNavigate: vi.fn() }));
vi.mock('@/features/streaming/streamStops', () => ({ stopOpenStreams: vi.fn() }));
vi.mock('./auth.api', () => ({ authApi: { logout: vi.fn() } }));
vi.mock('@/components/ui/action-toast', () => ({ actionToast: { error: vi.fn() } }));

const navigate = vi.fn();

const wrapper = ({ children }: { children: ReactNode }) => (
  <LanguageProvider>{children}</LanguageProvider>
);

describe('useLogout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem('bodycam.language', 'th');
    vi.mocked(useAppNavigate).mockReturnValue(navigate);
    vi.mocked(waitForPendingRefresh).mockResolvedValue(undefined);
    vi.mocked(authApi.logout).mockResolvedValue(undefined);
  });

  afterEach(() => {
    signOut();
  });

  it('clears locally first, then revokes the old token in the background', async () => {
    signIn([]);
    const { result } = renderHook(() => useLogout(), { wrapper });

    act(() => result.current());

    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(resetRefreshState).toHaveBeenCalled();
    expect(resetQueryCache).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/login', { replace: true, state: { signedOut: true } });
    await waitFor(() => expect(authApi.logout).toHaveBeenCalledWith('token'));
    expect(actionToast.error).not.toHaveBeenCalled();
  });

  it('stops the open video while the session can still authorise it, so the next sign-in has the whole quota', () => {
    signIn([]);
    let tokenAtStop: string | null = null;
    vi.mocked(stopOpenStreams).mockImplementation(() => {
      tokenAtStop = useAuthStore.getState().accessToken;
    });
    const { result } = renderHook(() => useLogout(), { wrapper });

    act(() => result.current());

    expect(tokenAtStop).toBe('token');
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('runs only once even when pressed twice', async () => {
    signIn([]);
    const { result } = renderHook(() => useLogout(), { wrapper });

    act(() => {
      result.current();
      result.current();
    });

    await waitFor(() => expect(authApi.logout).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('without a session only goes to the login page', () => {
    signOut();
    const { result } = renderHook(() => useLogout(), { wrapper });

    act(() => result.current());

    expect(navigate).toHaveBeenCalledWith('/login', { replace: true, state: { signedOut: true } });
    expect(waitForPendingRefresh).not.toHaveBeenCalled();
    expect(resetQueryCache).not.toHaveBeenCalled();
    expect(authApi.logout).not.toHaveBeenCalled();
  });

  it('tells the user when the server could not revoke the session', async () => {
    signIn([]);
    vi.mocked(authApi.logout).mockRejectedValue(new Error('down'));
    const { result } = renderHook(() => useLogout(), { wrapper });

    act(() => result.current());

    await waitFor(() =>
      expect(actionToast.error).toHaveBeenCalledWith(
        th['header.logoutFailedTitle'],
        th['auth.logoutServerFailed'],
      ),
    );
  });
});
