import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { authApi } from './auth.api';

vi.mock('@/lib/apiClient', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const USER = {
  id: '1', username: 'u', firstName: 'U', lastName: '', email: null,
  roleCode: 'VIEWER', roleName: 'Viewer', permissions: [],
};

describe('authApi', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
    vi.mocked(api.post).mockReset();
  });

  it('reads the auth config', async () => {
    const data = { sso: { enabled: false }, passwordLogin: { enabled: true } };
    vi.mocked(api.get).mockResolvedValue({ data });

    await expect(authApi.config()).resolves.toEqual(data);
    expect(api.get).toHaveBeenCalledWith('/auth/config');
  });

  it('rejects a login response with malformed permissions', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { accessToken: 't', user: { ...USER, permissions: [42] } } });

    await expect(authApi.login('u', 'p')).rejects.toThrow();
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
    vi.mocked(api.post).mockResolvedValue({ status: 204, data: '' });

    await expect(authApi.logout('abc')).resolves.toBeUndefined();
    expect(api.post).toHaveBeenCalledWith('/auth/logout', null, expect.objectContaining({
      headers: { Authorization: 'Bearer abc' },
    }));
  });

  it('logs out without an explicit header when no token is given', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: null });

    await authApi.logout(null);
    expect(api.post).toHaveBeenCalledWith('/auth/logout', null, expect.not.objectContaining({ headers: expect.anything() }));
  });

  it('posts the change password request', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: '' });

    await expect(authApi.changePassword({ oldPassword: 'Old-Password-1', newPassword: 'New-Password-1' })).resolves.toBeUndefined();
    expect(api.post).toHaveBeenCalledWith('/auth/change-password', { oldPassword: 'Old-Password-1', newPassword: 'New-Password-1' });
  });

  it('parses hasPassword on the current user and tolerates its absence', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { ...USER, hasPassword: true } });
    await expect(authApi.me()).resolves.toMatchObject({ hasPassword: true });

    vi.mocked(api.get).mockResolvedValue({ data: USER });
    const withoutFlag = await authApi.me();
    expect(withoutFlag.hasPassword).toBeUndefined();
  });

  it('posts the setup password request', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: '' });

    await expect(authApi.setupPassword({ username: 'op9', setupCode: 'ABCD-EFGH', newPassword: 'New-Password-1' })).resolves.toBeUndefined();
    expect(api.post).toHaveBeenCalledWith('/auth/setup-password', { username: 'op9', setupCode: 'ABCD-EFGH', newPassword: 'New-Password-1' });
  });

  it('posts the setup code request', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: '' });

    await expect(authApi.requestSetupCode('op9')).resolves.toBeUndefined();
    expect(api.post).toHaveBeenCalledWith('/auth/setup-code-request', { username: 'op9' });
  });
});
