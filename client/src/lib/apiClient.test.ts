import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Translate } from '@/i18n/LanguageProvider';
import { th } from '@/i18n/locales/th';
import { translate } from '@/i18n/translate';
import { deferred } from '@/test/deferred';
import { useAuthStore, type AuthUser } from '@/stores/authStore';
import {
  REFRESH_ATTEMPTS,
  REFRESH_RACE_RETRY_MS,
  REQUEST_TIMEOUT_MS,
  api,
  refreshSession,
  refreshToken,
  resetRefreshState,
  waitForPendingRefresh,
} from './apiClient';
import { apiErrorOf } from './apiError';
import { queryClient } from './queryClient';

const t: Translate = (key, params) => translate('th', key, params);

const USER: AuthUser = {
  id: '1',
  username: 'u',
  firstName: 'U', lastName: '',
  email: null,
  roleCode: 'VIEWER',
  roleName: 'Viewer',
  permissions: [],
};

function respond(config: InternalAxiosRequestConfig, status: number, data: unknown = {}) {
  const response = { data, status, statusText: '', headers: {}, config };
  if (status >= 200 && status < 300) return Promise.resolve(response);
  return Promise.reject(new AxiosError('fail', 'ERR', config, null, response));
}
const networkError = (config: InternalAxiosRequestConfig) =>
  Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK', config));
const okResponse = (data: unknown) => ({
  data,
  status: 200,
  statusText: '',
  headers: {},
  config: {} as InternalAxiosRequestConfig,
});

let refreshCalls = 0;
let refreshHandler: (config: InternalAxiosRequestConfig) => Promise<unknown>;

const adapter: AxiosAdapter = (config) => {
  const url = config.url ?? '';
  if (url.includes('/auth/refresh')) {
    refreshCalls += 1;
    return refreshHandler(config) as ReturnType<AxiosAdapter>;
  }
  if (config.headers.Authorization === 'Bearer new') return respond(config, 200);
  return respond(config, 401);
};

const origApi = api.defaults.adapter;
const origAxios = axios.defaults.adapter;

describe('api client', () => {
  beforeEach(() => {
    api.defaults.adapter = adapter;
    axios.defaults.adapter = adapter;
    refreshCalls = 0;
    resetRefreshState();
    refreshHandler = (c) => respond(c, 200, { accessToken: 'new', user: USER });
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
    useAuthStore.getState().setAuth('old', USER);
  });
  afterEach(() => {
    api.defaults.adapter = origApi;
    axios.defaults.adapter = origAxios;
    resetRefreshState();
    vi.useRealTimers();
  });

  it('refreshes once for three concurrent 401s and retries all', async () => {
    const results = await Promise.all([api.get('/a'), api.get('/b'), api.get('/c')]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(refreshCalls).toBe(1);
    expect(useAuthStore.getState().accessToken).toBe('new');
  });

  it('clears the session with a notice when refresh fails', async () => {
    refreshHandler = (c) => respond(c, 401);
    await expect(api.get('/a')).rejects.toBeTruthy();
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().notice).toEqual({ key: 'auth.sessionExpired' });
    expect(refreshCalls).toBe(1);
  });

  it('keeps the current session when refresh returns a malformed success body', async () => {
    refreshHandler = (c) => respond(c, 200, { accessToken: 123, user: { id: '2' } });

    await expect(refreshSession()).resolves.toEqual({ kind: 'unreachable' });
    expect(useAuthStore.getState()).toMatchObject({ accessToken: 'old', user: USER });
  });

  it('ignores a refresh result when the session changed meanwhile (epoch)', async () => {
    const pending = deferred<unknown>();
    refreshHandler = () => pending.promise;
    const inflight = refreshToken();
    useAuthStore.getState().setAuth('other', { ...USER, id: '2' });
    pending.resolve(okResponse({ accessToken: 'stale', user: USER }));
    await expect(inflight).resolves.toBeNull();
    expect(useAuthStore.getState().accessToken).toBe('other');
    expect(useAuthStore.getState().user?.id).toBe('2');
  });

  it('does not clear a new session when a stale refresh fails', async () => {
    const pending = deferred<unknown>();
    refreshHandler = () => pending.promise;
    const inflight = refreshToken();
    useAuthStore.getState().setAuth('other', { ...USER, id: '2' });
    pending.reject(new Error('401'));
    await expect(inflight).resolves.toBeNull();
    expect(useAuthStore.getState().accessToken).toBe('other');
  });

  it('does not revive a session after logout during refresh', async () => {
    const pending = deferred<unknown>();
    refreshHandler = () => pending.promise;
    const inflight = refreshToken();
    useAuthStore.getState().clear();
    pending.resolve(okResponse({ accessToken: 'stale', user: USER }));
    await expect(inflight).resolves.toBeNull();
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  describe('REFRESH_RACE (another tab rotated the same cookie)', () => {
    const race = (c: InternalAxiosRequestConfig) =>
      respond(c, 401, { statusCode: 401, code: 'REFRESH_RACE', message: 'race' });

    afterEach(() => vi.restoreAllMocks());

    it('waits, retries once and stays signed in', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      let call = 0;
      refreshHandler = (c) =>
        (call += 1) === 1 ? race(c) : respond(c, 200, { accessToken: 'new', user: USER });

      const outcome = refreshSession();
      await vi.advanceTimersByTimeAsync(REFRESH_RACE_RETRY_MS - 1);
      expect(refreshCalls).toBe(1);
      await vi.advanceTimersByTimeAsync(1);

      await expect(outcome).resolves.toEqual({ kind: 'ok', token: 'new' });
      expect(refreshCalls).toBe(2);
      expect(useAuthStore.getState().accessToken).toBe('new');
      expect(useAuthStore.getState().notice).toBeNull();
    });

    it('keeps trying while more than one other tab rotates the cookie', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      let call = 0;
      refreshHandler = (c) =>
        (call += 1) < 4 ? race(c) : respond(c, 200, { accessToken: 'new', user: USER });

      const outcome = refreshSession();
      await vi.advanceTimersByTimeAsync(REFRESH_RACE_RETRY_MS * 1.5 * 3);

      await expect(outcome).resolves.toEqual({ kind: 'ok', token: 'new' });
      expect(useAuthStore.getState().accessToken).toBe('new');
    });

    it('gives up after a few tries without signing the tab out, because another tab still holds the session', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      refreshHandler = race;

      const outcome = refreshSession();
      await vi.advanceTimersByTimeAsync(REFRESH_RACE_RETRY_MS * 1.5 * REFRESH_ATTEMPTS);

      await expect(outcome).resolves.toEqual({ kind: 'unreachable' });
      expect(refreshCalls).toBe(REFRESH_ATTEMPTS);
      expect(useAuthStore.getState()).toMatchObject({ accessToken: 'old', notice: null });
    });

    it('spreads the retries so tabs that collided once do not collide again', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      vi.spyOn(Math, 'random').mockReturnValue(0);
      let call = 0;
      refreshHandler = (c) =>
        (call += 1) === 1 ? race(c) : respond(c, 200, { accessToken: 'new', user: USER });

      const outcome = refreshSession();
      await vi.advanceTimersByTimeAsync(REFRESH_RACE_RETRY_MS / 2);

      await expect(outcome).resolves.toEqual({ kind: 'ok', token: 'new' });
    });

    it('waits in the 500–1000 ms band', () => {
      expect(REFRESH_RACE_RETRY_MS).toBeGreaterThanOrEqual(500);
      expect(REFRESH_RACE_RETRY_MS).toBeLessThanOrEqual(1000);
    });
  });

  describe('refresh answers with another account (signed in from another tab)', () => {
    const OTHER: AuthUser = { ...USER, id: '2', username: 'other' };

    beforeEach(() => {
      queryClient.clear();
      refreshHandler = (c) => respond(c, 200, { accessToken: 'new', user: OTHER });
    });

    it('rejects the request of the previous user instead of sending it as the other account', async () => {
      const sentAs: unknown[] = [];
      api.defaults.adapter = (config) => {
        sentAs.push(config.headers.Authorization);
        return adapter(config) as ReturnType<AxiosAdapter>;
      };

      await expect(api.patch('/users/7', { firstName: 'X' })).rejects.toMatchObject({
        response: { status: 401 },
      });
      expect(sentAs).toEqual(['Bearer old']);
    });

    it('explains that the account changed instead of asking to sign in again', async () => {
      const error: unknown = await api.patch('/users/7', { firstName: 'X' }).catch((e: unknown) => e);

      expect(apiErrorOf(error, t)).toMatchObject({
        status: 401,
        message: th['common.error.accountChanged'],
      });
    });

    it('continues as the other account with an empty query cache and a notice naming it', async () => {
      queryClient.setQueryData(['users', 'list'], { loadedBy: USER.username });

      await expect(refreshSession()).resolves.toEqual({ kind: 'switched' });

      expect(queryClient.getQueryData(['users', 'list'])).toBeUndefined();
      expect(useAuthStore.getState()).toMatchObject({
        accessToken: 'new',
        user: OTHER,
        notice: { key: 'auth.accountSwitched', params: { username: 'other' } },
      });
    });

    it('hands no token to code that was waiting for the previous user', async () => {
      await expect(refreshToken()).resolves.toBeNull();
    });
  });

  it('an expired session keeps the message of the server', async () => {
    refreshHandler = (c) => respond(c, 401, { code: 'UNAUTHORIZED' });
    api.defaults.adapter = (config) =>
      respond(config, 401, { code: 'UNAUTHORIZED', message: 'from the server' }) as ReturnType<AxiosAdapter>;

    const error: unknown = await api.get('/users').catch((e: unknown) => e);

    expect(apiErrorOf(error, t).message).toBe('from the server');
  });

  it('a refresh for the same user keeps the query cache and shows no notice', async () => {
    queryClient.setQueryData(['users', 'list'], { loadedBy: USER.username });

    await expect(refreshSession()).resolves.toEqual({ kind: 'ok', token: 'new' });

    expect(queryClient.getQueryData(['users', 'list'])).toEqual({ loadedBy: USER.username });
    expect(useAuthStore.getState().notice).toBeNull();
  });

  it('a network error during refresh keeps the session (unreachable)', async () => {
    refreshHandler = networkError;
    await expect(refreshSession()).resolves.toEqual({ kind: 'unreachable' });
    expect(useAuthStore.getState().accessToken).toBe('old');
    expect(useAuthStore.getState().user).toEqual(USER);
    expect(useAuthStore.getState().notice).toBeNull();
  });

  it('a 5xx during refresh keeps the session and rejects the original 401', async () => {
    refreshHandler = (c) => respond(c, 503, { statusCode: 503, message: 'down' });
    await expect(api.get('/a')).rejects.toMatchObject({ response: { status: 401 } });
    expect(useAuthStore.getState().accessToken).toBe('old');
    expect(useAuthStore.getState().notice).toBeNull();
  });

  it('a refresh the server never answers ends on its own and keeps the session', async () => {
    let limit: number | undefined;
    refreshHandler = (c) => {
      limit = c.timeout;
      return Promise.reject(new AxiosError('timeout', 'ECONNABORTED', c));
    };

    await expect(refreshSession()).resolves.toEqual({ kind: 'unreachable' });

    expect(limit).toBe(REQUEST_TIMEOUT_MS);
    expect(useAuthStore.getState().accessToken).toBe('old');
  });

  it('a 401 after signing out never refreshes, even for a request sent after the sign-out', async () => {
    useAuthStore.getState().clear();

    await expect(api.post('/streams/tok/stop')).rejects.toMatchObject({ response: { status: 401 } });

    expect(refreshCalls).toBe(0);
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('refreshToken keeps its string | null contract', async () => {
    await expect(refreshToken()).resolves.toBe('new');
    resetRefreshState();
    refreshHandler = networkError;
    await expect(refreshToken()).resolves.toBeNull();
  });

  it('no token (first visit): a 401 refresh adds no sessionExpired notice', async () => {
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
    refreshHandler = (c) => respond(c, 401, { statusCode: 401, code: 'REFRESH_INVALID' });

    await expect(refreshSession()).resolves.toEqual({ kind: 'unauthenticated' });
    expect(useAuthStore.getState().notice).toBeNull();
  });

  it('keeps a notice already waiting for the login page when there was no session', async () => {
    useAuthStore.getState().clear({ key: 'auth.sessionRevoked' });
    refreshHandler = (c) => respond(c, 401, { statusCode: 401, code: 'REFRESH_INVALID' });

    await refreshSession();
    expect(useAuthStore.getState().notice).toEqual({ key: 'auth.sessionRevoked' });
  });

  it('a settled refresh from before resetRefreshState does not drop the new in-flight one', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    const pending = [first, second];
    refreshHandler = () => pending.shift()!.promise;

    const old = refreshSession();
    resetRefreshState();
    const current = refreshSession();
    expect(refreshCalls).toBe(2);

    first.resolve(okResponse({ accessToken: 'a', user: USER }));
    await old;

    expect(refreshSession()).toBe(current);
    expect(refreshCalls).toBe(2);
    second.resolve(okResponse({ accessToken: 'b', user: USER }));
    await current;
  });

  describe('waitForPendingRefresh', () => {
    it('resolves at once when no refresh is running', async () => {
      await expect(waitForPendingRefresh()).resolves.toBeUndefined();
      expect(refreshCalls).toBe(0);
    });

    it('resolves only after the in-flight refresh settles, even if it fails', async () => {
      const pending = deferred<unknown>();
      refreshHandler = () => pending.promise;
      void refreshSession();

      let settled = false;
      const waiting = waitForPendingRefresh().then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);

      pending.reject(new AxiosError('Network Error', 'ERR_NETWORK'));
      await waiting;
      expect(settled).toBe(true);
    });
  });

  it('a 401 from POST /auth/login does not trigger a refresh or clear the session', async () => {
    await expect(api.post('/auth/login', { username: 'u', password: 'bad' })).rejects.toMatchObject({
      response: { status: 401 },
    });
    expect(refreshCalls).toBe(0);
    expect(useAuthStore.getState().accessToken).toBe('old');
    expect(useAuthStore.getState().notice).toBeNull();
  });

  it('sends no Authorization header when signed out', async () => {
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
    const seen: Array<string | undefined> = [];
    api.defaults.adapter = (config) => {
      seen.push(config.headers.Authorization as string | undefined);
      return respond(config, 200);
    };

    await api.get('/public');

    expect(seen).toEqual([undefined]);
  });

  it('a refresh that fails without an HTTP error keeps the session (unreachable)', async () => {
    refreshHandler = () => Promise.reject(new TypeError('bad body'));

    await expect(refreshSession()).resolves.toEqual({ kind: 'unreachable' });
    expect(useAuthStore.getState().accessToken).toBe('old');
    expect(useAuthStore.getState().notice).toBeNull();
  });

  it('a REFRESH_RACE retry is dropped when the session changed during the wait', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    refreshHandler = (c) => respond(c, 401, { statusCode: 401, code: 'REFRESH_RACE' });

    const outcome = refreshSession();
    await vi.advanceTimersByTimeAsync(0);
    useAuthStore.getState().setAuth('other', { ...USER, id: '2' });
    await vi.advanceTimersByTimeAsync(REFRESH_RACE_RETRY_MS * 1.5);

    await expect(outcome).resolves.toEqual({ kind: 'stale' });
    expect(refreshCalls).toBe(1);
    expect(useAuthStore.getState().accessToken).toBe('other');
  });

  it('a 401 with a non-string code is treated as an expired session', async () => {
    refreshHandler = (c) => respond(c, 401, { code: 42 });

    await expect(refreshSession()).resolves.toEqual({ kind: 'unauthenticated' });
    expect(useAuthStore.getState().notice).toEqual({ key: 'auth.sessionExpired' });
  });
});

