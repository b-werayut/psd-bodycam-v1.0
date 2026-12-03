import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { authApi } from './auth.api';

vi.mock('@/lib/apiClient', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const USER = { id: '1', username: 'u' };

describe('authApi', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
    vi.mocked(api.post).mockReset();
  });

  it('reads the auth config', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { passwordLogin: { enabled: true } } });

    await expect(authApi.config()).resolves.toEqual({ passwordLogin: { enabled: true } });
    expect(api.get).toHaveBeenCalledWith('/auth/config');
  });

  it('signs in with username and password', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { accessToken: 't', user: USER } });

    await expect(authApi.login('u', 'p')).resolves.toEqual({ accessToken: 't', user: USER });
    expect(api.post).toHaveBeenCalledWith('/auth/login', { username: 'u', password: 'p' });
  });

  it('exchanges an Entra id_token', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { accessToken: 't2', user: USER } });

    await expect(authApi.loginWithAzure('id')).resolves.toEqual({ accessToken: 't2', user: USER });
    expect(api.post).toHaveBeenCalledWith('/auth/azure', { idToken: 'id' });
  });

  it('reads the current user', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: USER });

    await expect(authApi.me()).resolves.toEqual(USER);
    expect(api.get).toHaveBeenCalledWith('/auth/me');
  });

  it('logs out with the given token as bearer', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { ok: true } });

    await expect(authApi.logout('abc')).resolves.toEqual({ ok: true });
    expect(api.post).toHaveBeenCalledWith('/auth/logout', null, {
      headers: { Authorization: 'Bearer abc' },
    });
  });

  it('logs out without an explicit header when no token is given', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: null });

    await authApi.logout(null);
    expect(api.post).toHaveBeenCalledWith('/auth/logout', null, { headers: undefined });
  });
});
