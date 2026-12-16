import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { translate } from '@/i18n/translate';
import { useAuthStore } from '@/stores/authStore';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { authApi } from './auth.api';
import { LoginPage } from './LoginPage';
import { completeAzureSignIn } from './msalClient';

vi.mock('./auth.api', () => ({
  authApi: { config: vi.fn(), login: vi.fn(), loginWithAzure: vi.fn() },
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

function renderLogin(state?: unknown) {
  window.localStorage.setItem('bodycam.language', 'th');
  return render(
    <LanguageProvider>
      <ThemeProvider>
        <MemoryRouter initialEntries={[{ pathname: '/login', state }]}>
          <LoginPage />
        </MemoryRouter>
      </ThemeProvider>
    </LanguageProvider>,
  );
}

const SETUP_LINK = translate('th', 'auth.setupLink');

describe('LoginPage setup password link', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
    vi.mocked(completeAzureSignIn).mockResolvedValue(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it('links to /setup-password while password sign-in is on', async () => {
    vi.mocked(authApi.config).mockResolvedValue({ sso: { enabled: false }, passwordLogin: { enabled: true } });
    renderLogin();
    expect(await screen.findByRole('link', { name: SETUP_LINK })).toHaveAttribute('href', '/setup-password');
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
    expect(screen.queryByRole('link', { name: SETUP_LINK })).toBeNull();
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
