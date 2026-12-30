import { beforeEach, describe, expect, it } from 'vitest';

import { useAuthStore, type AuthUser } from './authStore';

const user: AuthUser = {
  id: '1',
  username: 'op',
  firstName: 'สมชาย',
  lastName: 'ใจดี',
  email: null,
  roleCode: 'OPERATOR',
  roleName: 'OPERATOR',
  permissions: [],
};

describe('authStore', () => {
  beforeEach(() => {
    useAuthStore.setState(useAuthStore.getInitialState());
  });

  it('signedOut is true only from the user signing out until the next sign-in', () => {
    const { setAuth, clear } = useAuthStore.getState();
    const signedOut = () => useAuthStore.getState().signedOut;

    expect(signedOut()).toBe(false);
    clear();
    expect(signedOut()).toBe(true);
    setAuth('token', user);
    expect(signedOut()).toBe(false);
    clear({ key: 'auth.sessionExpired' });
    expect(signedOut()).toBe(false);
  });
});
