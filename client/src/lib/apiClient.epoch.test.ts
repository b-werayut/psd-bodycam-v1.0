import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { deferred } from '@/test/deferred';
import { useAuthStore, type AuthUser } from '@/stores/authStore';
import { api, resetRefreshState } from './apiClient';
import { ACCOUNT_CHANGED } from './apiError';

const USER: AuthUser = {
  id: '1',
  username: 'u',
  firstName: 'U', lastName: '',
  email: null,
  roleCode: 'VIEWER',
  roleName: 'Viewer',
  permissions: [],
};
const NEXT_USER: AuthUser = { ...USER, id: '2', username: 'next' };

const reject401 = (config: InternalAxiosRequestConfig) =>
  Promise.reject(
    new AxiosError('401', 'ERR', config, null, {
      data: { code: 'UNAUTHORIZED' },
      status: 401,
      statusText: '',
      headers: {},
      config,
    }),
  );

let refreshCalls = 0;
const origApi = api.defaults.adapter;
const origAxios = axios.defaults.adapter;

describe('api client: requests from an older session (epoch)', () => {
  beforeEach(() => {
    refreshCalls = 0;
    resetRefreshState();
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
    useAuthStore.getState().setAuth('old', USER);
  });
  afterEach(() => {
    api.defaults.adapter = origApi;
    axios.defaults.adapter = origAxios;
    resetRefreshState();
  });

  it('times out requests after 15 s', () => {
    expect(api.defaults.timeout).toBe(15_000);
  });

  it('a 401 for a request sent before logout does not refresh (no silent sign-in again)', async () => {
    const pending = deferred<unknown>();
    const refreshAdapter: AxiosAdapter = (config) => {
      if ((config.url ?? '').includes('/auth/refresh')) {
        refreshCalls += 1;
        return Promise.resolve({ data: { accessToken: 'revived', user: USER }, status: 200, statusText: '', headers: {}, config });
      }
      return pending.promise.then(() => reject401(config)) as ReturnType<AxiosAdapter>;
    };
    api.defaults.adapter = refreshAdapter;
    axios.defaults.adapter = refreshAdapter;

    const request = api.get('/slow');
    useAuthStore.getState().clear();
    pending.resolve(undefined);

    await expect(request).rejects.toBeTruthy();
    expect(refreshCalls).toBe(0);
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('a 401 for a request sent before another refresh finished retries with the new token, no second refresh', async () => {
    const pending = deferred<unknown>();
    const adapter: AxiosAdapter = (config) => {
      if ((config.url ?? '').includes('/auth/refresh')) {
        refreshCalls += 1;
        return Promise.resolve({ data: { accessToken: 'x', user: USER }, status: 200, statusText: '', headers: {}, config });
      }
      if (config.headers.Authorization === 'Bearer rotated') {
        return Promise.resolve({ data: { ok: true }, status: 200, statusText: '', headers: {}, config });
      }
      return pending.promise.then(() => reject401(config)) as ReturnType<AxiosAdapter>;
    };
    api.defaults.adapter = adapter;
    axios.defaults.adapter = adapter;

    const request = api.get('/slow');
    useAuthStore.getState().setAuth('rotated', USER);
    pending.resolve(undefined);

    await expect(request).resolves.toMatchObject({ status: 200 });
    expect(refreshCalls).toBe(0);
  });

  it('a 401 for a request of the previous user is rejected, never sent again as the user who signed in next', async () => {
    const pending = deferred<unknown>();
    const sentAs: unknown[] = [];
    const adapter: AxiosAdapter = (config) => {
      if ((config.url ?? '').includes('/auth/refresh')) refreshCalls += 1;
      sentAs.push(config.headers.Authorization);
      if (config.headers.Authorization === 'Bearer old') {
        return pending.promise.then(() => reject401(config)) as ReturnType<AxiosAdapter>;
      }
      return Promise.resolve({ data: { ok: true }, status: 200, statusText: '', headers: {}, config });
    };
    api.defaults.adapter = adapter;
    axios.defaults.adapter = adapter;

    const request = api.patch('/users/7', { firstName: 'X' });
    useAuthStore.getState().clear();
    useAuthStore.getState().setAuth('next', NEXT_USER);
    pending.resolve(undefined);

    await expect(request).rejects.toMatchObject({ code: ACCOUNT_CHANGED, response: { status: 401 } });
    expect(sentAs).toEqual(['Bearer old']);
    expect(refreshCalls).toBe(0);
    expect(useAuthStore.getState()).toMatchObject({ accessToken: 'next', user: NEXT_USER });
  });
});
