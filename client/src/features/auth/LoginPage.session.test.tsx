import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { th } from '@/i18n/locales/th';
import { api, resetRefreshState } from '@/lib/apiClient';
import { useAuthStore, type AuthUser } from '@/stores/authStore';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { LoginPage } from './LoginPage';
import { useLogout } from './useLogout';

const USER: AuthUser = {
  id: '1', username: 'operator', firstName: 'Operator', lastName: '', email: null,
  roleCode: 'VIEWER', roleName: 'Viewer', permissions: [],
};
const CONFIG = {
  sso: {
    enabled: true,
    clientId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    tenantId: '11111111-2222-3333-4444-555555555555',
    authority: 'https://login.microsoftonline.com/11111111-2222-3333-4444-555555555555',
  },
  passwordLogin: { enabled: true },
};

function respond(config: InternalAxiosRequestConfig, status: number, data: unknown) {
  const response = { data, status, statusText: '', headers: {}, config };
  return status >= 400
    ? Promise.reject(new AxiosError('fail', 'ERR', config, null, response))
    : Promise.resolve(response);
}

let requests: InternalAxiosRequestConfig[];
let refreshAnswer: AxiosAdapter;
const adapter: AxiosAdapter = (config) => {
  requests.push(config);
  if (config.url?.endsWith('/auth/refresh')) return refreshAnswer(config);
  if (config.url?.endsWith('/auth/config')) return respond(config, 200, CONFIG);
  throw new Error(`Unexpected request: ${config.url}`);
};
const originalApi = api.defaults.adapter;
const originalAxios = axios.defaults.adapter;
const originalBase = api.defaults.baseURL;
const refreshRequests = () => requests.filter((request) => request.url?.endsWith('/auth/refresh'));

function Home() {
  const logout = useLogout();
  return <><p>Home destination</p><button onClick={logout}>Log out</button></>;
}

function renderApp(path = '/login') {
  return render(
    <StrictMode>
      <LanguageProvider>
        <ThemeProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/" element={<Home />} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </LanguageProvider>
    </StrictMode>,
  );
}

describe('LoginPage session restoration', () => {
  beforeEach(() => {
    api.defaults.adapter = adapter;
    axios.defaults.adapter = adapter;
    resetRefreshState();
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
    window.localStorage.setItem('bodycam.language', 'th');
    requests = [];
    refreshAnswer = (config) => respond(config, 200, { accessToken: 'restored-token', user: USER });
  });

  afterEach(() => {
    api.defaults.adapter = originalApi;
    axios.defaults.adapter = originalAxios;
    api.defaults.baseURL = originalBase;
    vi.unstubAllGlobals();
    resetRefreshState();
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
  });

  it('restores a cookie session on a fresh visit to /login and goes home without signing in again', async () => {
    renderApp();

    expect(await screen.findByText('Home destination')).toBeInTheDocument();
    expect(useAuthStore.getState().accessToken).toBe('restored-token');
    expect(useAuthStore.getState().user).toEqual(USER);
    expect(refreshRequests()).toHaveLength(1);
    expect(refreshRequests()[0].withCredentials).toBe(true);
    expect(requests.some((request) => request.url?.endsWith('/auth/azure'))).toBe(false);
  });

  it('keeps the login form hidden until the session check finishes', async () => {
    let finish!: () => void;
    refreshAnswer = (config) => new Promise((resolve) => {
      finish = () => resolve(respond(config, 200, { accessToken: 'restored-token', user: USER }));
    });
    renderApp();

    await waitFor(() => expect(refreshRequests()).toHaveLength(1));
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByLabelText(th['auth.username'])).not.toBeInTheDocument();
    await act(async () => finish());
    expect(await screen.findByText('Home destination')).toBeInTheDocument();
  });

  it('goes home immediately when the in-memory session already exists', async () => {
    useAuthStore.getState().setAuth('existing-token', USER);
    renderApp();

    expect(await screen.findByText('Home destination')).toBeInTheDocument();
    expect(requests).toHaveLength(0);
  });

  it('shows the login form when the cookie session has expired', async () => {
    refreshAnswer = (config) => respond(config, 401, { code: 'REFRESH_INVALID', message: 'Expired' });
    renderApp();

    expect(await screen.findByLabelText(th['auth.username'])).toBeInTheDocument();
    expect(screen.queryByText('Home destination')).not.toBeInTheDocument();
    expect(refreshRequests()).toHaveLength(1);
    expect(useAuthStore.getState().notice).toBeNull();
  });

  it('allows retrying an unreachable session check without asking for credentials', async () => {
    refreshAnswer = (config) => Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK', config));
    renderApp();

    expect(await screen.findByRole('alert')).toHaveTextContent(th['auth.bootUnreachable.title']);
    expect(screen.queryByLabelText(th['auth.username'])).not.toBeInTheDocument();
    refreshAnswer = (config) => respond(config, 200, { accessToken: 'restored-token', user: USER });
    fireEvent.click(screen.getByRole('button', { name: th['common.retry'] }));

    expect(await screen.findByText('Home destination')).toBeInTheDocument();
    expect(refreshRequests()).toHaveLength(2);
  });

  it('does not silently sign back in while logout is pending', async () => {
    let finishLogout: (() => void) | undefined;
    api.defaults.baseURL = 'http://localhost/api';
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => {
      finishLogout = () => resolve(new Response(null, { status: 204 }));
    }));
    useAuthStore.getState().setAuth('old-token', USER);
    renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));

    expect(await screen.findByLabelText(th['auth.username'])).toBeInTheDocument();
    expect(refreshRequests()).toHaveLength(0);
    expect(useAuthStore.getState().accessToken).toBeNull();
    await waitFor(() => expect(finishLogout).toBeDefined());
    await act(async () => finishLogout?.());
    expect(screen.queryByText('Home destination')).not.toBeInTheDocument();
  });

  it('keeps a forced sign-out notice instead of restoring a session', async () => {
    useAuthStore.setState({ notice: { key: 'auth.sessionRevoked' } });
    renderApp();

    expect(await screen.findByLabelText(th['auth.username'])).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(th['auth.sessionRevoked']);
    expect(refreshRequests()).toHaveLength(0);
  });
});
