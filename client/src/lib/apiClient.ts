import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { loginResponseSchema } from '../features/auth/auth.contract';
import { useAuthStore, type AuthUser } from '../stores/authStore';
import { ACCOUNT_CHANGED, apiErrorCode } from './apiError';
import { isAuthEndpoint } from './authEndpoints';
import { resetQueryCache } from './queryClient';

const BASE = import.meta.env.VITE_API_BASE ?? '/api';

export const API_BASE = BASE;

export const REQUEST_TIMEOUT_MS = 15_000;

export const api = axios.create({ baseURL: BASE, withCredentials: true, timeout: REQUEST_TIMEOUT_MS });

type TrackedConfig = InternalAxiosRequestConfig & { _retried?: boolean; _epoch?: number; _userId?: string | undefined };

api.interceptors.request.use(
  (config: TrackedConfig) => {
    const { accessToken, epoch, user } = useAuthStore.getState();
    if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
    config._epoch = epoch;
    config._userId = user?.id;
    return config;
  },
  undefined,
  { synchronous: true },
);

export const REFRESH_RACE_RETRY_MS = 750;
export const REFRESH_ATTEMPTS = 6;

export type RefreshOutcome =
  | { kind: 'ok'; token: string }
  | { kind: 'switched' }
  | { kind: 'unauthenticated' }
  | { kind: 'unreachable' }
  | { kind: 'stale' };

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const waitForOtherTab = () => wait(REFRESH_RACE_RETRY_MS * (0.5 + Math.random()));

function continueAsOtherAccount(accessToken: string, user: AuthUser): void {
  const { setAuth, setNotice } = useAuthStore.getState();
  resetQueryCache();
  setAuth(accessToken, user);
  setNotice({ key: 'auth.accountSwitched', params: { username: user.username } });
}

async function doRefresh(): Promise<RefreshOutcome> {
  const { epoch, accessToken, user: previousUser } = useAuthStore.getState();
  const hadSession = accessToken !== null;
  const stale = () => useAuthStore.getState().epoch !== epoch;

  for (let attempt = 1; ; attempt += 1) {
    try {
      const { data } = await axios.post<unknown>(`${BASE}/auth/refresh`, null, {
        withCredentials: true,
        timeout: REQUEST_TIMEOUT_MS,
      });
      if (stale()) return { kind: 'stale' };
      const { accessToken: token, user } = loginResponseSchema.parse(data);
      if (previousUser && previousUser.id !== user.id) {
        continueAsOtherAccount(token, user);
        return { kind: 'switched' };
      }
      useAuthStore.getState().setAuth(token, user);
      return { kind: 'ok', token };
    } catch (error) {
      if (stale()) return { kind: 'stale' };
      if (!(error instanceof AxiosError) || error.response?.status !== 401) {
        return { kind: 'unreachable' };
      }
      if (apiErrorCode(error) === 'REFRESH_RACE') {
        if (attempt === REFRESH_ATTEMPTS) return { kind: 'unreachable' };
        await waitForOtherTab();
        if (stale()) return { kind: 'stale' };
        continue;
      }
      if (hadSession) useAuthStore.getState().clear({ key: 'auth.sessionExpired' });
      return { kind: 'unauthenticated' };
    }
  }
}

let refreshing: Promise<RefreshOutcome> | null = null;

export function refreshSession(): Promise<RefreshOutcome> {
  if (!refreshing) {
    const current: Promise<RefreshOutcome> = doRefresh().finally(() => {
      if (refreshing === current) refreshing = null;
    });
    refreshing = current;
  }
  return refreshing;
}

export function refreshToken(): Promise<string | null> {
  return refreshSession().then((outcome) => (outcome.kind === 'ok' ? outcome.token : null));
}

export function waitForPendingRefresh(): Promise<void> {
  return refreshing ? refreshing.then(() => undefined) : Promise.resolve();
}

export function resetRefreshState(): void {
  refreshing = null;
}

function sentByAnotherUser(request: TrackedConfig): boolean {
  const { user } = useAuthStore.getState();
  return user !== null && user.id !== request._userId;
}

api.interceptors.response.use(
  (res) => res,
  async (error: unknown) => {
    if (!axios.isAxiosError<unknown>(error)) throw error;
    const original: TrackedConfig | undefined = error.config;
    if (
      error.response?.status === 401 &&
      original &&
      !original._retried &&
      !isAuthEndpoint(original.url)
    ) {
      original._retried = true;
      if (!sentByAnotherUser(original)) {
        const { epoch, accessToken } = useAuthStore.getState();
        const token = accessToken && original._epoch === epoch ? await refreshToken() : accessToken;
        if (token) {
          original.headers.Authorization = `Bearer ${token}`;
          return api(original);
        }
      }
      if (sentByAnotherUser(original)) error.code = ACCOUNT_CHANGED;
    }
    return Promise.reject(error);
  },
);
