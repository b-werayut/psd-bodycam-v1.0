import { beforeEach, describe, expect, it, vi } from 'vitest';

const msal = vi.hoisted(() => {
  const app = {
    initialize: vi.fn(),
    loginRedirect: vi.fn(),
    handleRedirectPromise: vi.fn(),
    getAllAccounts: vi.fn(),
    clearCache: vi.fn(),
  };
  const ctor = vi.fn(function PublicClientApplication() {
    return app;
  });
  return { app, ctor };
});

vi.mock('@azure/msal-browser', () => ({ PublicClientApplication: msal.ctor }));

const SSO = {
  enabled: true as const,
  clientId: 'client-1',
  tenantId: 'tenant-1',
  authority: 'https://login.microsoftonline.com/tenant-1',
};

async function loadModule() {
  vi.resetModules();
  return import('./msalClient');
}

const stuck = Object.assign(new Error('stuck'), { errorCode: 'interaction_in_progress' });

describe('msalClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    msal.app.initialize.mockResolvedValue(undefined);
    msal.app.loginRedirect.mockResolvedValue(undefined);
    msal.app.handleRedirectPromise.mockResolvedValue(null);
    msal.app.getAllAccounts.mockReturnValue([]);
    msal.app.clearCache.mockResolvedValue(undefined);
  });

  it('builds one initialised client from the SSO config and reuses it', async () => {
    const { getMsal, AZURE_SCOPES } = await loadModule();

    const first = await getMsal(SSO);
    const second = await getMsal(SSO);

    expect(first).toBe(msal.app);
    expect(second).toBe(first);
    expect(msal.ctor).toHaveBeenCalledTimes(1);
    expect(msal.ctor).toHaveBeenCalledWith({
      auth: {
        clientId: 'client-1',
        authority: SSO.authority,
        redirectUri: window.location.origin,
        postLogoutRedirectUri: window.location.origin,
      },
      cache: { cacheLocation: 'sessionStorage' },
    });
    expect(msal.app.initialize).toHaveBeenCalledTimes(1);
    expect(AZURE_SCOPES).toEqual(['openid', 'profile', 'email']);
  });

  it('starts a redirect carrying the destination as state', async () => {
    const { startAzureSignIn } = await loadModule();

    await startAzureSignIn(SSO, '/tracking');

    expect(msal.app.loginRedirect).toHaveBeenCalledWith({
      scopes: ['openid', 'profile', 'email'],
      state: '/tracking',
    });
    expect(msal.app.handleRedirectPromise).not.toHaveBeenCalled();
  });

  it('clears a stuck interaction and retries the redirect once', async () => {
    const { startAzureSignIn } = await loadModule();
    msal.app.loginRedirect.mockRejectedValueOnce(stuck).mockResolvedValueOnce(undefined);
    msal.app.handleRedirectPromise.mockRejectedValueOnce(new Error('ignored'));

    await startAzureSignIn(SSO, '/');

    expect(msal.app.handleRedirectPromise).toHaveBeenCalledWith({
      navigateToLoginRequestUrl: false,
    });
    expect(msal.app.loginRedirect).toHaveBeenCalledTimes(2);
  });

  it('rethrows any other redirect failure', async () => {
    const { startAzureSignIn } = await loadModule();
    const failure = Object.assign(new Error('boom'), { errorCode: 'popup_window_error' });
    msal.app.loginRedirect.mockRejectedValueOnce(failure);

    await expect(startAzureSignIn(SSO, '/')).rejects.toBe(failure);
    expect(msal.app.loginRedirect).toHaveBeenCalledTimes(1);
  });

  it('completes the redirect in place', async () => {
    const { completeAzureSignIn } = await loadModule();
    const result = { idToken: 'id-token', state: '/x' };
    msal.app.handleRedirectPromise.mockResolvedValueOnce(result);

    await expect(completeAzureSignIn(SSO)).resolves.toBe(result);
    expect(msal.app.handleRedirectPromise).toHaveBeenCalledWith({
      navigateToLoginRequestUrl: false,
    });
  });

  it('clears the cache of every account and ignores failures', async () => {
    const { clearAzureSession } = await loadModule();
    const a = { homeAccountId: 'a' };
    const b = { homeAccountId: 'b' };
    msal.app.getAllAccounts.mockReturnValue([a, b]);
    msal.app.clearCache.mockRejectedValueOnce(new Error('nope')).mockResolvedValueOnce(undefined);

    await expect(clearAzureSession(SSO)).resolves.toBeUndefined();
    await Promise.resolve();

    expect(msal.app.clearCache).toHaveBeenCalledWith({ account: a });
    expect(msal.app.clearCache).toHaveBeenCalledWith({ account: b });
  });
});
