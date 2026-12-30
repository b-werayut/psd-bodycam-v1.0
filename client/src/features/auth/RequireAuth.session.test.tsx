import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { th } from '@/i18n/locales/th';
import { api, resetRefreshState } from '@/lib/apiClient';
import { connectRealtime } from '@/lib/socket';
import { RealtimeProvider } from '@/providers/RealtimeProvider';
import { useAuthStore, type AuthUser } from '@/stores/authStore';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { RequireAuth } from './RequireAuth';

vi.mock('@/lib/socket', () => ({ connectRealtime: vi.fn(), REALTIME_UNAUTHORIZED: 'unauthorized' }));

const USER: AuthUser = {
  id: '1',
  username: 'u',
  firstName: 'U', lastName: '',
  email: null,
  roleCode: 'VIEWER',
  roleName: 'Viewer',
  permissions: [],
};
const OTHER: AuthUser = { ...USER, id: '2', username: 'other' };

function reject(config: InternalAxiosRequestConfig, status: number, data: unknown) {
  const response = { data, status, statusText: '', headers: {}, config };
  return Promise.reject(new AxiosError('fail', 'ERR', config, null, response));
}

const signInAs = (accessToken: string, user: AuthUser) => (config: InternalAxiosRequestConfig) =>
  Promise.resolve({ data: { accessToken, user }, status: 200, statusText: '', headers: {}, config });

async function sendWithExpiredToken() {
  await act(async () => {
    await api.get('/users').catch(() => undefined);
  });
}

let refreshAnswer: (config: InternalAxiosRequestConfig) => ReturnType<AxiosAdapter>;
const adapter: AxiosAdapter = (config) =>
  (config.url ?? '').includes('/auth/refresh')
    ? refreshAnswer(config)
    : reject(config, 401, { statusCode: 401, code: 'UNAUTHORIZED', message: 'x' });

const origApi = api.defaults.adapter;
const origAxios = axios.defaults.adapter;

function LoginProbe() {
  const notice = useAuthStore((s) => s.notice);
  return <p>{`login|notice:${notice?.key ?? 'none'}`}</p>;
}

function renderApp(content: ReactNode = <p>protected content</p>) {
  return render(
    <ThemeProvider>
      <LanguageProvider>
        <MemoryRouter initialEntries={['/users']}>
          <Routes>
            <Route path="/login" element={<LoginProbe />} />
            <Route
              path="/*"
              element={
                <RequireAuth>
                  {content}
                </RequireAuth>
              }
            />
          </Routes>
        </MemoryRouter>
      </LanguageProvider>
    </ThemeProvider>,
  );
}

describe('RequireAuth + apiClient session notices', () => {
  beforeEach(() => {
    api.defaults.adapter = adapter;
    axios.defaults.adapter = adapter;
    resetRefreshState();
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
    refreshAnswer = (c) =>
      reject(c, 401, { statusCode: 401, code: 'REFRESH_INVALID', message: 'หมดอายุ' });
  });
  afterEach(() => {
    vi.mocked(connectRealtime).mockReset();
    api.defaults.adapter = origApi;
    axios.defaults.adapter = origAxios;
    resetRefreshState();
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
  });

  it('first visit (no token): boot refresh 401 lands on /login with no sessionExpired notice', async () => {
    renderApp();
    expect(await screen.findByText('login|notice:none')).toBeInTheDocument();
  });

  it('signed in: a 401 refresh mid-session lands on /login with the sessionExpired notice', async () => {
    useAuthStore.getState().setAuth('old', USER);
    renderApp();
    expect(screen.getByText('protected content')).toBeInTheDocument();

    await sendWithExpiredToken();

    expect(await screen.findByText('login|notice:auth.sessionExpired')).toBeInTheDocument();
  });

  it('another account took over the session: the page starts over without what the previous user typed', async () => {
    refreshAnswer = signInAs('other-token', OTHER);
    useAuthStore.getState().setAuth('old', USER);
    renderApp(<input aria-label="draft" />);
    await userEvent.type(screen.getByLabelText('draft'), 'typed by u');

    await sendWithExpiredToken();

    expect(screen.getByLabelText('draft')).toHaveValue('');
    expect(screen.queryByText(/^login\|/)).toBeNull();
  });

  it('a refresh for the same user keeps what is typed on the page', async () => {
    refreshAnswer = signInAs('new-token', USER);
    useAuthStore.getState().setAuth('old', USER);
    renderApp(<input aria-label="draft" />);
    await userEvent.type(screen.getByLabelText('draft'), 'typed by u');

    await sendWithExpiredToken();

    expect(useAuthStore.getState().accessToken).toBe('new-token');
    expect(screen.getByLabelText('draft')).toHaveValue('typed by u');
  });

  it('another account took over the session: the old socket closes and a new one connects as that account', async () => {
    const openSocket = () => ({
      connected: true, active: true, on: vi.fn(), off: vi.fn(), connect: vi.fn(), disconnect: vi.fn(),
    });
    const first = openSocket();
    const second = openSocket();
    vi.mocked(connectRealtime).mockReturnValueOnce(first as never).mockReturnValueOnce(second as never);
    refreshAnswer = signInAs('other-token', OTHER);
    useAuthStore.getState().setAuth('old', USER);
    renderApp(<RealtimeProvider><p>protected content</p></RealtimeProvider>);
    expect(connectRealtime).toHaveBeenCalledTimes(1);

    await sendWithExpiredToken();

    expect(first.disconnect).toHaveBeenCalledTimes(1);
    expect(connectRealtime).toHaveBeenCalledTimes(2);
    expect(vi.mocked(connectRealtime).mock.calls[1]?.[0]()).toBe('other-token');
    expect(second.disconnect).not.toHaveBeenCalled();
  });

  it('server unreachable at boot: shows retry instead of /login', async () => {
    refreshAnswer = (c) => Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK', c));
    renderApp();
    expect(await screen.findByText(th['auth.bootUnreachable.title'])).toBeInTheDocument();
    expect(screen.queryByText(/^login\|/)).toBeNull();
  });
});
