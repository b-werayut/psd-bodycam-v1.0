import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '../stores/authStore';
import { isAuthEndpoint } from './authEndpoints';

const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api';

export const API_BASE = BASE;

export const REQUEST_TIMEOUT_MS = 15_000;

export const api = axios.create({ baseURL: BASE, withCredentials: true, timeout: REQUEST_TIMEOUT_MS });

type TrackedConfig = InternalAxiosRequestConfig & { _retried?: boolean; _epoch?: number };

api.interceptors.request.use(
  (config: TrackedConfig) => {
    const { accessToken, epoch } = useAuthStore.getState();
    if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
    config._epoch = epoch;
    return config;
  },
  undefined,
  { synchronous: true },
);

export const REFRESH_RACE_RETRY_MS = 750;

export type RefreshOutcome =
  | { kind: 'ok'; token: string }
  | { kind: 'unauthenticated' }
  | { kind: 'unreachable' }
  | { kind: 'stale' };

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function refreshErrorCode(error: unknown): string | undefined {
  if (!(error instanceof AxiosError)) return undefined;
  const code = (error.response?.data as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' ? code : undefined;
}

async function doRefresh(): Promise<RefreshOutcome> {
  const { epoch, accessToken } = useAuthStore.getState();
  const hadSession = accessToken !== null;
  const stale = () => useAuthStore.getState().epoch !== epoch;

  for (let attempt = 1; ; attempt += 1) {
    try {
      const r = await axios.post(`${BASE}/auth/refresh`, null, { withCredentials: true });
      if (stale()) return { kind: 'stale' };
      useAuthStore.getState().setAuth(r.data.accessToken, r.data.user);
      return { kind: 'ok', token: r.data.accessToken as string };
    } catch (error) {
      if (stale()) return { kind: 'stale' };
      const status = error instanceof AxiosError ? error.response?.status : undefined;
      if (status !== 401) return { kind: 'unreachable' };
      if (refreshErrorCode(error) === 'REFRESH_RACE' && attempt === 1) {
        await wait(REFRESH_RACE_RETRY_MS);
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

api.interceptors.response.use(
  (res) => res,
  async (error: AxiosError) => {
    const original = error.config as TrackedConfig | undefined;
    if (
      error.response?.status === 401 &&
      original &&
      !original._retried &&
      !isAuthEndpoint(original.url)
    ) {
      original._retried = true;
      const { epoch, accessToken } = useAuthStore.getState();
      if (original._epoch !== undefined && original._epoch !== epoch) {
        if (!accessToken) return Promise.reject(error);
        original.headers.Authorization = `Bearer ${accessToken}`;
        original._epoch = epoch;
        return api(original);
      }
      const token = await refreshToken();
      if (token) {
        original.headers.Authorization = `Bearer ${token}`;
        return api(original);
      }
    }
    return Promise.reject(error);
  },
);
