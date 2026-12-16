import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resetRefreshState } from '@/lib/apiClient';
import { resetQueryCache } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';
import { signOutLocally } from './signOutLocally';

vi.mock('@/lib/apiClient', () => ({ resetRefreshState: vi.fn() }));
vi.mock('@/lib/queryClient', () => ({ resetQueryCache: vi.fn() }));

describe('signOutLocally', () => {
  beforeEach(() => {
    vi.mocked(resetRefreshState).mockReset();
    vi.mocked(resetQueryCache).mockReset();
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
  });

  it('does nothing when the session is already gone', () => {
    signOutLocally({ key: 'auth.passwordChanged' });
    expect(useAuthStore.getState().notice).toBeNull();
    expect(resetQueryCache).not.toHaveBeenCalled();
    expect(resetRefreshState).not.toHaveBeenCalled();
  });

  it('clears the session and sets the notice while signed in', () => {
    useAuthStore.setState({ accessToken: 'token' });
    signOutLocally({ key: 'auth.passwordChanged' });
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().notice).toEqual({ key: 'auth.passwordChanged' });
    expect(resetQueryCache).toHaveBeenCalledTimes(1);
    expect(resetRefreshState).toHaveBeenCalledTimes(1);
  });

  it('keeps the signed-in username in the notice for the login page', () => {
    useAuthStore.setState({
      accessToken: 'token',
      user: {
        id: 'u1',
        username: 'operator1',
        firstName: '',
        lastName: '',
        email: '',
        roleCode: 'OPERATOR',
        roleName: '',
        permissions: [],
        hasPassword: true,
      },
    });
    signOutLocally({ key: 'auth.passwordChanged' });
    expect(useAuthStore.getState().notice).toEqual({ key: 'auth.passwordChanged', username: 'operator1' });
  });
});
