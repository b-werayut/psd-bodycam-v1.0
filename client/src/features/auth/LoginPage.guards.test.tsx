import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { refreshSession } from '@/lib/apiClient';
import { useAuthStore } from '@/stores/authStore';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { authApi } from './auth.api';
import { loginMethodsOf } from './loginOptions';
import { LoginPage } from './LoginPage';
import { startAzureSignIn } from './msalClient';

vi.mock('./auth.api', () => ({
  authApi: { config: vi.fn(), login: vi.fn(), loginWithAzure: vi.fn() },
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
vi.mock('./loginOptions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./loginOptions')>();
  return { ...actual, loginMethodsOf: vi.fn(actual.loginMethodsOf) };
});

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function renderLogin() {
  return render(
    <LanguageProvider>
      <ThemeProvider>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/" element={<p>home</p>} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </LanguageProvider>,
  );
}

describe('LoginPage defensive guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(refreshSession).mockResolvedValue({ kind: 'unauthenticated' });
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    window.localStorage.setItem('bodycam.language', 'th');
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
  });

  it('the SSO button does nothing when the loaded config has SSO turned off', async () => {
    vi.mocked(authApi.config).mockResolvedValue({
      sso: { enabled: false },
      passwordLogin: { enabled: true },
    });
    vi.mocked(loginMethodsOf).mockReturnValue({ sso: true, password: true, passwordOnly: false });

    renderLogin();
    const button = await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);

    expect(startAzureSignIn).not.toHaveBeenCalled();
    expect(button).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
