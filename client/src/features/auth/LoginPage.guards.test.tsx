import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { useAuthStore } from '@/stores/authStore';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { authApi } from './auth.api';
import { resolveLoginDestination } from './loginDestination';
import { loginMethodsOf } from './loginOptions';
import { LoginPage } from './LoginPage';
import { startAzureSignIn } from './msalClient';

vi.mock('./auth.api', () => ({
  authApi: { config: vi.fn(), login: vi.fn(), loginWithAzure: vi.fn() },
}));
vi.mock('./msalClient', () => ({
  startAzureSignIn: vi.fn(),
  completeAzureSignIn: vi.fn(),
  clearAzureSession: vi.fn(),
}));
vi.mock('./loginDestination', () => ({ resolveLoginDestination: vi.fn() }));
vi.mock('./loginOptions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./loginOptions')>();
  return { ...actual, loginMethodsOf: vi.fn(actual.loginMethodsOf) };
});

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const USER = {
  id: 'u1',
  username: 'operator',
  roleCode: 'OPERATOR' as const,
  roleName: 'Operator',
  firstName: 'Operator',
  lastName: '',
  email: null,
  permissions: [],
};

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
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    window.localStorage.setItem('bodycam.language', 'th');
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
  });

  it('a blocked destination without its path still raises the notice with an empty path', async () => {
    vi.mocked(authApi.config).mockResolvedValue({
      sso: { enabled: false },
      passwordLogin: { enabled: true },
    });
    vi.mocked(resolveLoginDestination).mockReturnValue({ to: '/', blocked: true });
    vi.mocked(authApi.login).mockResolvedValue({ accessToken: 'token', user: USER });

    renderLogin();
    fireEvent.change(await screen.findByLabelText('ชื่อผู้ใช้'), { target: { value: 'operator' } });
    fireEvent.change(screen.getByLabelText('รหัสผ่าน'), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(await screen.findByText('home')).toBeInTheDocument();
    expect(useAuthStore.getState().notice).toEqual({
      key: 'auth.destinationBlocked',
      params: { path: '' },
    });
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
