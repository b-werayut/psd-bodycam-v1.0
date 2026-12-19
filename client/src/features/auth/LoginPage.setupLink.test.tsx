import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { refreshSession } from '@/lib/apiClient';
import { translate } from '@/i18n/translate';
import { useAuthStore } from '@/stores/authStore';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { Toaster } from '@/components/ui/sonner';
import { authApi } from './auth.api';
import { LoginPage } from './LoginPage';
import { completeAzureSignIn } from './msalClient';

vi.mock('./auth.api', () => ({
  authApi: { config: vi.fn(), login: vi.fn(), loginWithAzure: vi.fn(), setupPassword: vi.fn() },
}));
vi.mock('@/lib/apiClient', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/apiClient')>(),
  refreshSession: vi.fn(),
}));
vi.mock('./msalClient', () => ({
  startAzureSignIn: vi.fn(),
  completeAzureSignIn: vi.fn(),
  clearAzureSession: vi.fn(),
}));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}{location.hash}|{location.key}</output>;
}

function renderLogin(state?: unknown) {
  window.localStorage.setItem('bodycam.language', 'th');
  return render(
    <LanguageProvider>
      <ThemeProvider>
        <MemoryRouter initialEntries={[{ pathname: '/login', search: '?source=internal', hash: '#credentials', state }]}>
          <LoginPage />
          <LocationProbe />
        </MemoryRouter>
        <Toaster />
      </ThemeProvider>
    </LanguageProvider>,
  );
}

const SETUP_LINK = translate('th', 'auth.setupLink');

describe('LoginPage inline password setup', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    vi.mocked(refreshSession).mockResolvedValue({ kind: 'unauthenticated' });
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
    vi.mocked(completeAzureSignIn).mockResolvedValue(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it('switches both ways within the same card and URL, retaining the username and clearing the password', async () => {
    const events = userEvent.setup();
    vi.mocked(authApi.config).mockResolvedValue({ sso: { enabled: false }, passwordLogin: { enabled: true } });
    const { container } = renderLogin();
    const switchButton = await screen.findByRole('button', { name: SETUP_LINK });
    const scene = container.querySelector('.auth-form-scene');
    const backdrop = container.querySelector('[data-slot="auth-security-backdrop"]');
    const location = screen.getByTestId('location').textContent;
    await events.type(screen.getByLabelText(translate('th', 'auth.username')), 'operator1');
    await events.type(screen.getByLabelText(translate('th', 'auth.password')), 'old-password');
    await events.click(switchButton);

    expect(await screen.findByRole('heading', { name: translate('th', 'auth.setup.title') })).toBeInTheDocument();
    expect(screen.getByLabelText(translate('th', 'auth.username'))).toHaveValue('operator1');
    expect(screen.getByLabelText(translate('th', 'auth.username'))).toHaveFocus();
    expect(screen.getByTestId('location')).toHaveTextContent(location!);
    expect(container.querySelector('[data-slot="auth-security-backdrop"]')).toBe(backdrop);
    expect(container.querySelector('.auth-form-scene')).toBe(scene);
    expect(screen.getByRole('region', { name: translate('th', 'auth.setup.title') })).toBeInTheDocument();

    await events.type(screen.getByLabelText(translate('th', 'auth.setup.code')), 'temporary-code');
    await events.click(screen.getByRole('button', { name: translate('th', 'auth.setup.back') }));
    expect(await screen.findByRole('heading', { name: 'Body Worn Camera' })).toBeInTheDocument();
    expect(screen.getByLabelText(translate('th', 'auth.username'))).toHaveValue('operator1');
    expect(screen.getByLabelText(translate('th', 'auth.password'))).toHaveValue('');
    expect(screen.getByTestId('location')).toHaveTextContent(location!);

    await events.click(screen.getByRole('button', { name: SETUP_LINK }));
    expect(await screen.findByLabelText(translate('th', 'auth.setup.code'))).toHaveValue('');
    expect(authApi.config).toHaveBeenCalledTimes(1);
  });

  it('sets the password and returns to login with the username and password focus without navigating', async () => {
    const events = userEvent.setup();
    vi.mocked(authApi.config).mockResolvedValue({ sso: { enabled: false }, passwordLogin: { enabled: true } });
    vi.mocked(authApi.setupPassword).mockResolvedValue(undefined);
    renderLogin({ from: '/tracking' });
    await events.click(await screen.findByRole('button', { name: SETUP_LINK }));
    await events.type(await screen.findByLabelText(translate('th', 'auth.username')), 'op9');
    await events.type(screen.getByLabelText(translate('th', 'auth.setup.code')), 'abcd-efgh');
    await events.type(screen.getByLabelText(translate('th', 'auth.setup.newPassword')), 'New-Password-1');
    await events.type(screen.getByLabelText(translate('th', 'auth.setup.confirmPassword')), 'New-Password-1');
    await events.click(screen.getByRole('button', { name: translate('th', 'auth.setup.submit') }));

    expect(authApi.setupPassword).toHaveBeenCalledWith({ username: 'op9', setupCode: 'abcd-efgh', newPassword: 'New-Password-1' });
    expect(await screen.findByRole('heading', { name: 'Body Worn Camera' })).toBeInTheDocument();
    expect(screen.getByLabelText(translate('th', 'auth.username'))).toHaveValue('op9');
    expect(screen.getByLabelText(translate('th', 'auth.password'))).toHaveValue('');
    expect(screen.getByLabelText(translate('th', 'auth.password'))).toHaveFocus();
    expect(screen.getByTestId('location')).toHaveTextContent('/login?source=internal#credentials|default');
    expect(await screen.findByText(translate('th', 'auth.setup.done'))).toBeInTheDocument();
    expect(authApi.config).toHaveBeenCalledTimes(1);
  });

  it('keeps an invalid code error in the setup form without navigating', async () => {
    const events = userEvent.setup();
    const error = new AxiosError('Request failed');
    error.response = { status: 400, data: { code: 'SETUP_CODE_INVALID', message: 'รหัสตั้งค่าไม่ถูกต้อง' } } as never;
    vi.mocked(authApi.config).mockResolvedValue({ sso: { enabled: false }, passwordLogin: { enabled: true } });
    vi.mocked(authApi.setupPassword).mockRejectedValue(error);
    renderLogin();
    await events.click(await screen.findByRole('button', { name: SETUP_LINK }));
    await events.type(await screen.findByLabelText(translate('th', 'auth.username')), 'op9');
    await events.type(screen.getByLabelText(translate('th', 'auth.setup.code')), 'invalid-code');
    await events.type(screen.getByLabelText(translate('th', 'auth.setup.newPassword')), 'New-Password-1');
    await events.type(screen.getByLabelText(translate('th', 'auth.setup.confirmPassword')), 'New-Password-1');
    await events.click(screen.getByRole('button', { name: translate('th', 'auth.setup.submit') }));
    expect(await screen.findByRole('alert')).toHaveTextContent('รหัสตั้งค่าไม่ถูกต้อง');
    expect(screen.getByRole('heading', { name: translate('th', 'auth.setup.title') })).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/login?source=internal#credentials|default');
  });

  it('hides the link when password sign-in is off', async () => {
    vi.mocked(authApi.config).mockResolvedValue({
      sso: {
        enabled: true,
        clientId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
        tenantId: '11111111-2222-3333-4444-555555555555',
        authority: 'https://login.microsoftonline.com/11111111-2222-3333-4444-555555555555',
      },
      passwordLogin: { enabled: false },
    });
    renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });
    expect(screen.queryByRole('button', { name: SETUP_LINK })).toBeNull();
  });

  it('prefills the username passed in the location state', async () => {
    vi.mocked(authApi.config).mockResolvedValue({ sso: { enabled: false }, passwordLogin: { enabled: true } });
    renderLogin({ username: 'bob' });
    expect(await screen.findByLabelText(translate('th', 'auth.username'))).toHaveValue('bob');
  });

  it('prefills the username carried by the sign-out notice', async () => {
    vi.mocked(authApi.config).mockResolvedValue({ sso: { enabled: false }, passwordLogin: { enabled: true } });
    useAuthStore.setState({ notice: { key: 'auth.passwordChanged', username: 'operator1' } });
    renderLogin();
    expect(await screen.findByLabelText(translate('th', 'auth.username'))).toHaveValue('operator1');
  });

  it('prefers the username in the location state over the notice', async () => {
    vi.mocked(authApi.config).mockResolvedValue({ sso: { enabled: false }, passwordLogin: { enabled: true } });
    useAuthStore.setState({ notice: { key: 'auth.passwordChanged', username: 'operator1' } });
    renderLogin({ username: 'bob' });
    expect(await screen.findByLabelText(translate('th', 'auth.username'))).toHaveValue('bob');
  });

  it('ignores a username state that is not a string', async () => {
    vi.mocked(authApi.config).mockResolvedValue({ sso: { enabled: false }, passwordLogin: { enabled: true } });
    renderLogin({ username: 42 });
    expect(await screen.findByLabelText(translate('th', 'auth.username'))).toHaveValue('');
  });
});
