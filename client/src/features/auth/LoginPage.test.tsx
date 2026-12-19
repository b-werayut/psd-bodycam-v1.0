import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError } from 'axios';
import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import psdDarkLogo from '@/assets/logo/psd-dark-login.png';
import psdLightLogo from '@/assets/logo/psd-light-login.png';
import { actionToast } from '@/components/ui/action-toast';
import { refreshSession } from '@/lib/apiClient';
import { th } from '@/i18n/locales/th';
import { useAuthStore } from '@/stores/authStore';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { authApi, type AuthConfig } from './auth.api';
import { LoginPage } from './LoginPage';
import { Toaster } from '@/components/ui/sonner';
import { clearAzureSession, completeAzureSignIn, startAzureSignIn } from './msalClient';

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

const SSO_ENABLED: AuthConfig = {
  sso: {
    enabled: true,
    clientId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    tenantId: '11111111-2222-3333-4444-555555555555',
    authority: 'https://login.microsoftonline.com/11111111-2222-3333-4444-555555555555',
  },
  passwordLogin: { enabled: true },
};

const SESSION_USER = {
  id: 'u1',
  username: 'operator',
  roleCode: 'SUPER_ADMIN' as const,
  roleName: 'Admin',
  firstName: 'Operator', lastName: '',
  email: null,
  permissions: ['devices:read'],
};

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function createMemoryStorage(): Storage {
  const values = new Map<string, string>();

  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => {
      values.delete(key);
    },
    setItem: (key, value) => {
      values.set(key, String(value));
    },
  };
}

function renderLogin(language: 'th' | 'en' = 'th') {
  window.localStorage.setItem('bodycam.language', language);
  return render(
    <LanguageProvider>
      <ThemeProvider>
        <MemoryRouter>
          <LoginPage />
        </MemoryRouter>
        <Toaster />
      </ThemeProvider>
    </LanguageProvider>,
  );
}

function apiRejection(status: number, data: Record<string, unknown>) {
  const rejection = new AxiosError('Request failed');
  rejection.response = { status, data } as never;
  return rejection;
}

function asReturningFromAzure() {
  window.location.hash = '#code=abc123&state=%2Ftracking';
}

async function openPasswordForm() {
  await screen.findByLabelText('ชื่อผู้ใช้');
}

describe('LoginPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: createMemoryStorage(),
    });
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
    vi.mocked(authApi.config).mockResolvedValue(SSO_ENABLED);
    vi.mocked(refreshSession).mockResolvedValue({ kind: 'unauthenticated' });
    vi.mocked(completeAzureSignIn).mockResolvedValue(null);
    vi.mocked(clearAzureSession).mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.location.hash = '';
    useAuthStore.setState({ accessToken: null, user: null, notice: null });
  });

  it('แสดงฟอร์มชื่อผู้ใช้และรหัสผ่านเป็นค่าเริ่มต้นควบคู่กับ SSO', async () => {
    renderLogin();

    const sso = await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });
    expect(sso).toBeInTheDocument();
    const username = screen.getByLabelText('ชื่อผู้ใช้');
    expect(username).toBeRequired();
    expect(username).toHaveAttribute('name', 'username');
    expect(username).toHaveAttribute('placeholder', 'somchai.s');
    expect(username).toHaveAttribute('autocapitalize', 'none');
    expect(username).toHaveAttribute('spellcheck', 'false');
    const password = screen.getByLabelText('รหัสผ่าน');
    expect(password).toBeRequired();
    expect(password).toHaveAttribute('name', 'password');
    expect(password).not.toHaveAttribute('placeholder');
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'เข้าสู่ระบบด้วยชื่อผู้ใช้และรหัสผ่าน' }),
    ).not.toBeInTheDocument();
  });

  it('**ถูกระงับระหว่างใช้งาน -> หน้า login บอกสาเหตุ** ไม่ใช่เด้งมาเฉย ๆ', async () => {
    useAuthStore.getState().setNotice({ key: 'auth.sessionRevoked' });

    renderLogin();

    expect(
      await screen.findByText(/ผู้ดูแลระบบระงับการเข้าระบบของบัญชีนี้/),
    ).toBeInTheDocument();
    expect(useAuthStore.getState().notice).toBeNull();
  });

  it('a toast raised on the way out (background logout failed) shows on the login page', async () => {
    renderLogin();
    actionToast.error(th['header.logoutFailedTitle'], th['auth.logoutServerFailed']);
    expect(await screen.findByText(th['header.logoutFailedTitle'])).toBeInTheDocument();
  });

  it('the password-changed notice is neutral, not the destructive alert', async () => {
    useAuthStore.setState({ notice: { key: 'auth.passwordChanged' } });
    renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });
    const notice = document.querySelector('[data-slot="signed-out-notice"]');
    expect(notice).toHaveTextContent(th['auth.passwordChanged']);
    expect(notice?.className).not.toContain('text-destructive');
  });

  it('the password-setup notice is neutral, not the destructive alert', async () => {
    useAuthStore.setState({ notice: { key: 'auth.passwordSetup' } });
    renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });
    const notice = document.querySelector('[data-slot="signed-out-notice"]');
    expect(notice).toHaveTextContent('ตั้งรหัสผ่านใหม่ด้วยรหัสตั้งค่าแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่');
    expect(notice?.className).not.toContain('text-destructive');
  });

  it('other signed-out notices stay destructive', async () => {
    useAuthStore.setState({ notice: { key: 'auth.sessionRevoked' } });
    renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });
    const notice = document.querySelector('[data-slot="signed-out-notice"]');
    expect(notice?.className).toContain('text-destructive');
  });

  it('a notice still waiting (e.g. logoutServerFailed) shows as the persistent Alert', async () => {
    useAuthStore.setState({ notice: { key: 'auth.logoutServerFailed' } });
    renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });
    const notice = document.querySelector('[data-slot="signed-out-notice"]');
    expect(notice).toHaveTextContent(th['auth.logoutServerFailed']);
  });

  it('**ข้อความต้องรอดใน StrictMode ด้วย** — dev รัน initializer ซ้ำ รอบสองได้ null', async () => {
    useAuthStore.setState({ notice: { key: 'auth.sessionRevoked' } });
    window.localStorage.setItem('bodycam.language', 'th');

    render(
      <StrictMode>
        <LanguageProvider>
          <ThemeProvider>
            <MemoryRouter>
              <LoginPage />
            </MemoryRouter>
          </ThemeProvider>
        </LanguageProvider>
      </StrictMode>,
    );

    expect(
      await screen.findByText(/ผู้ดูแลระบบระงับการเข้าระบบของบัญชีนี้/),
    ).toBeInTheDocument();
  });

  it('ไม่มี notice -> ไม่มีแถบข้อความค้างบนหน้า login', async () => {
    renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });

    expect(document.querySelector('[data-slot="signed-out-notice"]')).toBeNull();
  });

  it('ใช้โลโก้ PSD คู่กับชื่อระบบ ไม่มีชื่อ PSD Sentinel เดิม', async () => {
    renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });

    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Body Worn Camera' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('ระบบบริหารกล้องติดตัวสำหรับใช้งานภายในองค์กร'),
    ).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'PSD' })).toBeInTheDocument();
    expect(screen.queryByText(/Sentinel/)).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'เลือกภาษา' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'เปลี่ยนเป็นโหมดมืด' })).toBeInTheDocument();
  });

  it('ใช้คำอธิบายภาษาอังกฤษที่สื่อความหมายเดียวกับภาษาไทย', async () => {
    renderLogin('en');

    expect(
      await screen.findByText(
        'Enterprise body-worn camera management',
      ),
    ).toBeInTheDocument();
  });

  it('รวมตัวเลือกภาษาและธีมไว้ใน glass utility dock เดียว', async () => {
    renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });

    const utilityDock = screen.getByRole('group', { name: 'ตัวเลือกภาษาและธีม' });
    expect(utilityDock).toHaveAttribute('data-slot', 'auth-utility-dock');
    expect(within(utilityDock).getByRole('group', { name: 'เลือกภาษา' })).toBeInTheDocument();
    expect(
      within(utilityDock).getByRole('button', { name: 'เปลี่ยนเป็นโหมดมืด' }),
    ).toBeInTheDocument();
    expect(utilityDock.querySelector('[data-orientation="vertical"]')).toBeInTheDocument();
    expect(
      utilityDock.querySelector('[data-slot="language-indicator"]'),
    ).toHaveAttribute('data-surface', 'glass');
  });

  it('ใช้ชื่อผลิตภัณฑ์รองแบบอ่านตามธรรมชาติ ไม่บังคับ uppercase หรือ tracking กว้าง', async () => {
    renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });

    const productDescriptor = screen.getByRole('heading', {
      level: 1,
      name: 'Body Worn Camera',
    });
    expect(productDescriptor).toHaveClass('auth-login-title');
    expect(
      screen.getByText('ระบบบริหารกล้องติดตัวสำหรับใช้งานภายในองค์กร'),
    ).toHaveClass('auth-login-description', 'text-balance');
    expect(productDescriptor).not.toHaveClass('uppercase');
    expect(productDescriptor).not.toHaveClass('tracking-[0.14em]');
  });

  it('ใช้ชื่อ Body Worn Camera ในชื่อแท็บเบราว์เซอร์', async () => {
    renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });

    expect(document.title).toBe('เข้าสู่ระบบ · PSD Body Worn Camera');
  });

  it('แสดง wordmark แนวนอนในพื้นที่ที่อ่านโลโก้ได้ชัด', async () => {
    window.localStorage.setItem('bodycam.theme', 'light');
    renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });

    const logo = screen.getByRole('img', { name: 'PSD' });
    expect(logo).toHaveAttribute('src', psdLightLogo);
    expect(logo.parentElement).toHaveClass(
      'h-16',
      'w-40',
      'p-3',
    );
    expect(logo.parentElement?.className).not.toMatch(/ring|border|bg-/);
    expect(logo).toHaveAttribute('width', '932');
    expect(logo).toHaveAttribute('height', '235');
    expect(logo).toHaveClass('h-auto', 'w-full', 'object-contain');
  });

  it('เปลี่ยนเป็นโลโก้สำหรับ dark mode เมื่อผู้ใช้สลับธีม', async () => {
    window.localStorage.setItem('bodycam.theme', 'light');
    renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });

    fireEvent.click(screen.getByRole('button', { name: 'เปลี่ยนเป็นโหมดมืด' }));

    const logo = screen.getByRole('img', { name: 'PSD' });
    expect(logo).toHaveAttribute('src', psdDarkLogo);
    expect(logo.parentElement).toHaveClass(
      'h-16',
      'w-40',
      'p-3',
    );
    expect(logo.parentElement?.className).not.toMatch(/ring|border|bg-/);
  });

  it('ใช้ปุ่ม SSO แบบกระจกกึ่งโปร่งโดยไม่แย่งความเด่นจากปุ่มหลัก', async () => {
    renderLogin();

    const sso = await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });
    expect(sso).toHaveClass('auth-glass-secondary-action', 'border', 'border-input');
    expect(sso).not.toHaveClass('bg-primary');
  });

  it('รวมการเข้าสู่ระบบไว้ในการ์ดเดี่ยว ไม่มีแผงโปรโมตแยกข้าง', async () => {
    renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });

    const loginCard = screen.getByRole('region', { name: 'Body Worn Camera' });
    expect(loginCard).toHaveClass(
      'auth-glass-panel',
      'auth-glass-panel--clear',
      'auth-login-card--premium',
      'max-w-[430px]',
      'rounded-2xl',
      'border',
      'backdrop-blur-2xl',
      'backdrop-saturate-150',
    );
    expect(loginCard).toContainElement(
      screen.getByRole('heading', { level: 1, name: 'Body Worn Camera' }),
    );
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
  });

  it('ใช้สัดส่วนการ์ดและช่องกรอกตรงกับหน้าอ้างอิง', async () => {
    const { container } = renderLogin();
    const sso = await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });

    const loginCard = screen.getByRole('region', { name: 'Body Worn Camera' });
    const cardBody = container.querySelector('.auth-login-card-body');
    const footer = container.querySelector('.auth-login-card-footer');
    expect(loginCard).toHaveClass('max-w-[430px]');
    expect(loginCard).not.toHaveClass('max-w-[530px]');
    expect(cardBody).toHaveClass('sm:px-8');
    expect(footer).toHaveClass('sm:px-8');
    expect(sso).toHaveClass('min-h-12', 'px-4', 'py-3');
    expect(screen.getByLabelText('ชื่อผู้ใช้')).toHaveClass('h-[46px]', 'rounded-lg', 'px-3.5');
    expect(screen.getByLabelText('รหัสผ่าน')).toHaveClass('h-[46px]', 'rounded-lg', 'px-3.5');
    expect(screen.getByRole('button', { name: 'เข้าสู่ระบบ' })).toHaveClass('h-12');
  });

  it('ใช้ช่องกรอกแบบกระจกกึ่งโปร่งเฉพาะหน้า login', async () => {
    renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });

    expect(screen.getByLabelText('ชื่อผู้ใช้')).toHaveClass('auth-glass-field');
    expect(screen.getByLabelText('รหัสผ่าน')).toHaveClass('auth-glass-field');
  });

  it('ใช้พื้นหลัง Prism Glass เพียงชั้นเดียวและซ่อนจาก accessibility tree', async () => {
    const { container } = renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });

    const backdrops = container.querySelectorAll('[data-slot="auth-security-backdrop"]');
    expect(backdrops).toHaveLength(1);

    const backdrop = backdrops[0];
    expect(backdrop).toBeInTheDocument();
    expect(backdrop).toHaveAttribute('alt', '');
    expect(backdrop).toHaveAttribute('aria-hidden', 'true');
    expect(backdrop).toHaveAttribute('data-visual', 'prism-glass');
    expect(backdrop).toHaveAttribute(
      'src',
      expect.stringContaining('prism-glass-background.webp'),
    );
    expect(backdrop).toHaveClass('auth-security-backdrop');
  });

  it('ใช้การ์ดกระจกบางและปรับภาพพื้นหลังเดิมตาม dark mode โดยไม่สลับเป็นภาพชุดที่สอง', async () => {
    window.localStorage.setItem('bodycam.theme', 'light');
    const { container } = renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });

    const loginCard = screen.getByRole('region', { name: 'Body Worn Camera' });
    const backdrop = container.querySelector('[data-slot="auth-security-backdrop"]');
    const lightBackdropSrc = backdrop?.getAttribute('src');

    expect(loginCard).toHaveClass('auth-login-card--thin-glass');
    expect(backdrop).toHaveClass('auth-security-backdrop--theme-responsive');

    fireEvent.click(screen.getByRole('button', { name: 'เปลี่ยนเป็นโหมดมืด' }));

    expect(document.documentElement).toHaveClass('dark');
    expect(container.querySelectorAll('[data-slot="auth-security-backdrop"]')).toHaveLength(1);
    expect(backdrop).toHaveAttribute('src', lightBackdropSrc);
  });

  it('มีจุดยึด layout สำหรับกระชับการ์ดบนหน้าจอที่มีความสูงจำกัด', async () => {
    const { container } = renderLogin();
    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });

    expect(screen.getByRole('main')).toHaveClass(
      'auth-login-page',
      'overflow-x-hidden',
      'overflow-y-auto',
    );
    expect(screen.getByRole('main')).not.toHaveClass('overflow-hidden');
    expect(screen.getByRole('region', { name: 'Body Worn Camera' })).toHaveClass(
      'auth-login-card',
    );
    expect(container.querySelector('.auth-login-stage')).toBeInTheDocument();
    expect(container.querySelector('.auth-login-card-body')).toBeInTheDocument();
    expect(container.querySelector('.auth-login-card-footer')).toBeInTheDocument();
  });

  it('กดปุ่ม SSO โดยไม่ส่งเส้นทางเดิมไปกับ MSAL', async () => {
    vi.mocked(startAzureSignIn).mockImplementation(() => new Promise(() => {}));

    render(
      <LanguageProvider>
        <ThemeProvider>
          <MemoryRouter
            initialEntries={[{ pathname: '/login', state: { from: '/tracking' } }]}
          >
            <LoginPage />
          </MemoryRouter>
        </ThemeProvider>
      </LanguageProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ }));

    await waitFor(() => {
      expect(startAzureSignIn).toHaveBeenCalledWith(SSO_ENABLED.sso);
    });
    expect(await screen.findByText('กำลังไปที่ Microsoft…')).toBeInTheDocument();
  });

  it('กลับมาจาก Microsoft = แลก id_token แล้วไปหน้าแรกแม้ state มีเส้นทางเดิม', async () => {
    vi.mocked(completeAzureSignIn).mockResolvedValue({
      idToken: 'id-token-from-entra',
      state: '/tracking',
    } as never);
    vi.mocked(authApi.loginWithAzure).mockResolvedValue({
      accessToken: 'token',
      user: SESSION_USER,
    });
    asReturningFromAzure();

    render(
      <LanguageProvider>
        <ThemeProvider>
          <MemoryRouter
            initialEntries={['/login']}
          >
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/" element={<p>หน้าแรก</p>} />
              <Route path="/tracking" element={<p>Tracking destination</p>} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </LanguageProvider>,
    );

    expect(await screen.findByText('หน้าแรก')).toBeInTheDocument();
    expect(screen.queryByText('Tracking destination')).not.toBeInTheDocument();
    expect(authApi.loginWithAzure).toHaveBeenCalledWith('id-token-from-entra');
    expect(clearAzureSession).toHaveBeenCalled();
  });

  it('บัญชียังไม่ได้ลงทะเบียน = แสดงข้อความจาก backend ตรง ๆ ไม่กลืนเป็น error ลอย ๆ', async () => {
    const { AxiosError } = await import('axios');
    const rejection = new AxiosError('Request failed');
    rejection.response = {
      status: 401,
      data: { message: 'บัญชี ghost@psd.co.th ยังไม่ได้ลงทะเบียนในระบบ ติดต่อผู้ดูแลระบบ' },
    } as never;

    vi.mocked(completeAzureSignIn).mockResolvedValue({ idToken: 'id-token' } as never);
    vi.mocked(authApi.loginWithAzure).mockRejectedValue(rejection);
    asReturningFromAzure();

    renderLogin();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'บัญชี ghost@psd.co.th ยังไม่ได้ลงทะเบียนในระบบ',
    );
    expect(screen.getByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ })).toBeEnabled();
  });

  it('เริ่ม SSO ไม่สำเร็จเพราะ flag ค้าง = ต้องขึ้นข้อความ ห้ามเงียบ', async () => {
    vi.mocked(startAzureSignIn).mockRejectedValue({ errorCode: 'interaction_in_progress' });

    renderLogin();
    fireEvent.click(await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('รีเฟรชหน้านี้');
    expect(screen.getByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ })).toBeEnabled();
  });

  it('เริ่ม SSO ล้มด้วยเหตุอื่น = ขึ้นข้อความเช่นกัน', async () => {
    vi.mocked(startAzureSignIn).mockRejectedValue({ errorCode: 'endpoints_resolution_error' });

    renderLogin();
    fireEvent.click(await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'เชื่อมต่อกับ Microsoft ไม่สำเร็จ',
    );
    expect(screen.getByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ }).parentElement)
      .toContainElement(alert);
    expect(screen.getByLabelText('ชื่อผู้ใช้')).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByLabelText('รหัสผ่าน')).toHaveAttribute('aria-invalid', 'false');
  });

  it('ผู้ใช้กดยกเลิกที่หน้า Microsoft = ไม่ขึ้นข้อความ error', async () => {
    vi.mocked(completeAzureSignIn).mockRejectedValue({ errorCode: 'user_cancelled' });
    asReturningFromAzure();

    renderLogin();

    await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('ปิด SSO ที่ backend = กางฟอร์มรหัสผ่านไว้เลย ไม่มีปุ่ม SSO', async () => {
    vi.mocked(authApi.config).mockResolvedValue({
      sso: { enabled: false },
      passwordLogin: { enabled: true },
    });

    renderLogin();

    expect(await screen.findByLabelText('ชื่อผู้ใช้')).toBeRequired();
    expect(
      screen.queryByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ }),
    ).not.toBeInTheDocument();
    expect(completeAzureSignIn).not.toHaveBeenCalled();
  });

  it('AUTH_PASSWORD_LOGIN_ENABLED=false = ไม่มีช่องรหัสผ่านให้เห็นหรือกางออกมาได้เลย', async () => {
    vi.mocked(authApi.config).mockResolvedValue({
      ...SSO_ENABLED,
      passwordLogin: { enabled: false },
    });

    renderLogin();

    expect(await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ })).toBeInTheDocument();
    expect(screen.queryByLabelText('ชื่อผู้ใช้')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('รหัสผ่าน')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'เข้าสู่ระบบด้วยชื่อผู้ใช้และรหัสผ่าน' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('หรือ')).not.toBeInTheDocument();
  });

  it('backend ปิดทุกวิธีเข้าสู่ระบบ = แสดงคำอธิบายและลองตรวจสอบใหม่ได้', async () => {
    vi.mocked(authApi.config)
      .mockResolvedValueOnce({
        sso: { enabled: false },
        passwordLogin: { enabled: false },
      })
      .mockResolvedValueOnce(SSO_ENABLED);

    renderLogin();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ไม่มีวิธีเข้าสู่ระบบที่พร้อมใช้งาน');
    expect(screen.queryByLabelText('ชื่อผู้ใช้')).not.toBeInTheDocument();

    fireEvent.click(within(alert).getByRole('button', { name: 'ลองใหม่' }));

    expect(
      await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText('ไม่มีวิธีเข้าสู่ระบบที่พร้อมใช้งาน')).not.toBeInTheDocument();
  });

  it('อ่าน /auth/config ไม่ได้ = บอกว่า SSO อาจไม่ครบและยังเข้าด้วยรหัสผ่านได้', async () => {
    vi.mocked(authApi.config).mockRejectedValue(new Error('offline'));

    renderLogin();

    expect(await screen.findByLabelText('ชื่อผู้ใช้')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'ไม่สามารถตรวจสอบตัวเลือกการเข้าสู่ระบบขององค์กร',
    );
    expect(screen.getByRole('button', { name: 'ลองใหม่' })).toBeEnabled();
  });

  it('ลองโหลด Auth Config ซ้ำได้โดยไม่เสียฟอร์มรหัสผ่าน', async () => {
    vi.mocked(authApi.config)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(SSO_ENABLED);

    renderLogin();

    expect(await screen.findByLabelText('ชื่อผู้ใช้')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));

    expect(
      await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('ชื่อผู้ใช้')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('เปิดหน้าตามปกติ = ไม่เรียก MSAL เลย และไม่มีวงหมุนค้าง', async () => {
    vi.mocked(completeAzureSignIn).mockImplementation(() => new Promise(() => {}));

    renderLogin();

    expect(
      await screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ }),
    ).toBeInTheDocument();
    expect(completeAzureSignIn).not.toHaveBeenCalled();
    expect(screen.queryByText('กำลังเตรียมหน้าเข้าสู่ระบบ')).not.toBeInTheDocument();

    await openPasswordForm();
    expect(screen.getByLabelText('ชื่อผู้ใช้')).toBeInTheDocument();
  });

  it('shows the backend message for a temporary lock', async () => {
    vi.mocked(authApi.login).mockRejectedValue(
      apiRejection(401, {
        code: 'ACCOUNT_LOCKED_TEMPORARY',
        message: 'บัญชีถูกล็อกชั่วคราว',
        details: { retryAfterMinutes: 12 },
      }),
    );
    renderLogin();
    await openPasswordForm();

    fireEvent.change(screen.getByLabelText('ชื่อผู้ใช้'), { target: { value: 'operator' } });
    fireEvent.change(screen.getByLabelText('รหัสผ่าน'), { target: { value: 'wrong-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('บัญชีถูกล็อกชั่วคราว');
    expect(screen.getByLabelText('ชื่อผู้ใช้')).toHaveAttribute('aria-invalid', 'false');
  });

  it('เข้าสู่ระบบด้วยรหัสผ่านแล้วไปหน้าแรกแม้มีเส้นทางเดิม', async () => {
    vi.mocked(authApi.login).mockResolvedValue({ accessToken: 'token', user: SESSION_USER });

    render(
      <LanguageProvider>
        <ThemeProvider>
          <MemoryRouter
            initialEntries={[{ pathname: '/login', state: { from: '/tracking' } }]}
          >
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/" element={<p>หน้าแรก</p>} />
              <Route path="/tracking" element={<p>Tracking destination</p>} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </LanguageProvider>,
    );

    await openPasswordForm();
    fireEvent.change(screen.getByLabelText('ชื่อผู้ใช้'), { target: { value: 'operator' } });
    fireEvent.change(screen.getByLabelText('รหัสผ่าน'), { target: { value: 'password' } });
    fireEvent.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(await screen.findByText('หน้าแรก')).toBeInTheDocument();
    expect(screen.queryByText('Tracking destination')).not.toBeInTheDocument();
    expect(authApi.login).toHaveBeenCalledWith('operator', 'password');
  });

  it('ใช้สีน้ำเงินกรมท่าจากโลโก้กับปุ่มเข้าสู่ระบบโดยไม่ใช้ลูกศรสีส้ม', async () => {
    renderLogin();
    await openPasswordForm();

    const submit = screen.getByRole('button', { name: 'เข้าสู่ระบบ' });
    expect(submit).toHaveClass(
      'h-12',
      'auth-login-primary-action',
      'text-white',
    );
    expect(submit).not.toHaveClass('bg-[var(--auth-action)]');
    expect(submit).not.toHaveClass('bg-primary');
    expect(submit).not.toHaveClass('shadow-md');
    expect(submit).not.toHaveClass('shadow-lg');
    expect(submit.querySelector('[data-icon="inline-end"]')).not.toHaveClass(
      'text-brand-accent',
    );
  });

  it('ประกาศว่ากรอกไม่ครบและย้าย focus ไปชื่อผู้ใช้โดยไม่เรียก API', async () => {
    renderLogin();
    await openPasswordForm();

    fireEvent.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(screen.queryByText('กรอกชื่อผู้ใช้และรหัสผ่าน')).not.toBeInTheDocument();
    expect(screen.getByText('กรอกชื่อผู้ใช้')).toBeInTheDocument();
    expect(screen.getByText('กรอกรหัสผ่าน')).toBeInTheDocument();
    expect(screen.getByLabelText('ชื่อผู้ใช้')).toHaveFocus();
    for (const [field, errorId] of [
      [screen.getByLabelText('ชื่อผู้ใช้'), 'username-error'],
      [screen.getByLabelText('รหัสผ่าน'), 'password-error'],
    ] as const) {
      expect(field).toBeRequired();
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(field).toHaveAttribute('aria-describedby', errorId);
    }
    expect(authApi.login).not.toHaveBeenCalled();
  });

  it('ทำเครื่องหมายเฉพาะช่องที่ขาดและคืนสถานะปกติเมื่อกรอกครบ', async () => {
    renderLogin();
    await openPasswordForm();

    const username = screen.getByLabelText('ชื่อผู้ใช้');
    const password = screen.getByLabelText('รหัสผ่าน');
    fireEvent.change(username, { target: { value: 'operator' } });
    fireEvent.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(username).toHaveAttribute('aria-invalid', 'false');
    expect(username).not.toHaveClass('border-destructive/60');
    expect(password).toHaveAttribute('aria-invalid', 'true');
    expect(password).toHaveAttribute('aria-describedby', 'password-error');
    expect(password).toHaveFocus();

    fireEvent.change(password, { target: { value: 'password' } });

    expect(password).toHaveAttribute('aria-invalid', 'false');
    expect(password).not.toHaveClass('border-destructive/60');
    expect(screen.queryByText('กรอกรหัสผ่าน')).not.toBeInTheDocument();
  });

  it('วาง credential error ภายในฟอร์มรหัสผ่าน', async () => {
    vi.mocked(authApi.login).mockRejectedValue(
      apiRejection(401, { code: 'INVALID_CREDENTIALS', message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' }),
    );
    renderLogin();
    await openPasswordForm();

    fireEvent.change(screen.getByLabelText('ชื่อผู้ใช้'), { target: { value: 'operator' } });
    fireEvent.change(screen.getByLabelText('รหัสผ่าน'), { target: { value: 'wrong-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    const alert = await screen.findByRole('alert');
    expect(document.querySelector('#password-form')).toContainElement(alert);
    expect(screen.getByLabelText('ชื่อผู้ใช้')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('รหัสผ่าน')).toHaveAttribute('aria-invalid', 'true');
  });

  it('วาง network error ภายในฟอร์มโดยไม่กล่าวหาว่าค่าที่กรอกผิด', async () => {
    vi.mocked(authApi.login).mockRejectedValue(apiRejection(500, { code: 'INTERNAL_ERROR' }));
    renderLogin();
    await openPasswordForm();

    fireEvent.change(screen.getByLabelText('ชื่อผู้ใช้'), { target: { value: 'operator' } });
    fireEvent.change(screen.getByLabelText('รหัสผ่าน'), { target: { value: 'password' } });
    fireEvent.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    const alert = await screen.findByRole('alert');
    expect(document.querySelector('#password-form')).toContainElement(alert);
    expect(screen.getByLabelText('ชื่อผู้ใช้')).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByLabelText('รหัสผ่าน')).toHaveAttribute('aria-invalid', 'false');
  });

  it('too many attempts says so instead of a connection error', async () => {
    vi.mocked(authApi.login).mockRejectedValue(
      apiRejection(429, { code: 'TOO_MANY_REQUESTS', message: 'ส่งคำขอถี่เกินไป ลองใหม่ภายหลัง' }),
    );
    renderLogin();
    await openPasswordForm();

    fireEvent.change(screen.getByLabelText('ชื่อผู้ใช้'), { target: { value: 'operator' } });
    fireEvent.change(screen.getByLabelText('รหัสผ่าน'), { target: { value: 'password' } });
    fireEvent.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('ลองเข้าสู่ระบบหลายครั้งเกินไป รอสักครู่แล้วลองใหม่');
    expect(screen.getByLabelText('ชื่อผู้ใช้')).toHaveAttribute('aria-invalid', 'false');
  });

  it('เก็บค่าที่กรอกไว้และบอกว่ารหัสผ่านไม่ถูกต้อง', async () => {
    vi.mocked(authApi.login).mockRejectedValue(
      apiRejection(401, { code: 'INVALID_CREDENTIALS', message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' }),
    );
    renderLogin();
    await openPasswordForm();

    fireEvent.change(screen.getByLabelText('ชื่อผู้ใช้'), { target: { value: 'operator' } });
    fireEvent.change(screen.getByLabelText('รหัสผ่าน'), { target: { value: 'wrong-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    });
    expect(screen.getByLabelText('ชื่อผู้ใช้')).toHaveValue('operator');
  });

  it('ล้าง credential error เมื่อผู้ใช้เริ่มแก้ข้อมูล', async () => {
    vi.mocked(authApi.login).mockRejectedValue(
      apiRejection(401, { code: 'INVALID_CREDENTIALS', message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' }),
    );
    renderLogin();
    await openPasswordForm();

    const username = screen.getByLabelText('ชื่อผู้ใช้');
    const password = screen.getByLabelText('รหัสผ่าน');
    fireEvent.change(username, { target: { value: 'operator' } });
    fireEvent.change(password, { target: { value: 'wrong-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง',
    );

    fireEvent.change(password, { target: { value: 'corrected-password' } });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(username).toHaveAttribute('aria-invalid', 'false');
    expect(password).toHaveAttribute('aria-invalid', 'false');
  });

  it('รอการตั้งค่าบนพื้นหลัง Login โดยไม่แสดง skeleton หรือการ์ดที่เปลี่ยนขนาด', async () => {
    let resolveConfig: (config: AuthConfig) => void = () => {};
    vi.mocked(authApi.config).mockReturnValue(new Promise((resolve) => {
      resolveConfig = resolve;
    }));

    const { container } = renderLogin();

    expect(screen.getByRole('main')).toHaveClass('auth-login-page');
    expect(screen.getByRole('status')).toHaveAccessibleName();
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
    expect(container.querySelector('[data-loading-layout]')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Body Worn Camera' })).toBeNull();
    expect(screen.queryByLabelText('ชื่อผู้ใช้')).toBeNull();

    await act(async () => {
      resolveConfig({ sso: { enabled: false }, passwordLogin: { enabled: true } });
    });

    expect(await screen.findByLabelText('ชื่อผู้ใช้')).toBeEnabled();
    expect(screen.getByRole('region', { name: 'Body Worn Camera' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('แสดงสถานะรอที่มีชื่ออ่านออกเสียงขณะเตรียมหน้าเข้าสู่ระบบ', () => {
    vi.mocked(authApi.config).mockImplementation(() => new Promise(() => {}));

    renderLogin();

    expect(screen.getByRole('status')).toHaveAccessibleName();
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
  });

  it('ให้ผู้ใช้คีย์บอร์ดเปิด/ปิดการแสดงรหัสผ่านได้', async () => {
    renderLogin();
    await openPasswordForm();

    const password = screen.getByLabelText('รหัสผ่าน');
    const reveal = screen.getByRole('button', { name: 'แสดงรหัสผ่าน' });
    expect(reveal).toHaveClass('size-11');

    expect(reveal).not.toHaveAttribute('tabindex', '-1');
    expect(password).toHaveAttribute('type', 'password');
    expect(reveal.querySelector('.lucide-eye-off')).toBeInTheDocument();
    expect(reveal.querySelector('.lucide-eye')).not.toBeInTheDocument();

    fireEvent.click(reveal);
    expect(password).toHaveAttribute('type', 'text');
    const conceal = screen.getByRole('button', { name: 'ซ่อนรหัสผ่าน' });
    expect(conceal.querySelector('.lucide-eye')).toBeInTheDocument();
    expect(conceal.querySelector('.lucide-eye-off')).not.toBeInTheDocument();
  });

  it('แสดงงานทั้งหมดเป็นภาษาอังกฤษตามค่าที่บันทึกไว้', async () => {
    renderLogin('en');

    expect(
      await screen.findByRole('button', { name: 'Sign in with Microsoft' }),
    ).toBeInTheDocument();

    expect(screen.getByLabelText('Username')).toBeRequired();
    expect(screen.getByLabelText('Username')).toHaveAttribute(
      'placeholder',
      'somchai.s',
    );
    expect(screen.getByLabelText('Password')).toBeRequired();
    expect(screen.getByLabelText('Password')).not.toHaveAttribute('placeholder');
    expect(screen.getByRole('button', { name: 'Show password' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  describe('ปลายทางหลังเข้าสู่ระบบเมื่อเปลี่ยนบัญชี', () => {
    function renderWithDestination(from: unknown) {
      window.localStorage.setItem('bodycam.language', 'th');
      return render(
        <LanguageProvider>
          <ThemeProvider>
            <MemoryRouter
              initialEntries={[{ pathname: '/login', state: { from } }]}
            >
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/" element={<p>หน้าแรก</p>} />
                <Route path="/settings" element={<p>หน้าตั้งค่าระบบ</p>} />
              </Routes>
            </MemoryRouter>
          </ThemeProvider>
        </LanguageProvider>,
      );
    }

    async function signInAs(permissions: string[]) {
      vi.mocked(authApi.login).mockResolvedValue({
        accessToken: 'token-new',
        user: { ...SESSION_USER, id: 'u2', username: 'field1', roleCode: 'OPERATOR', permissions },
      });
      await openPasswordForm();
      fireEvent.change(screen.getByLabelText('ชื่อผู้ใช้'), { target: { value: 'field1' } });
      fireEvent.change(screen.getByLabelText('รหัสผ่าน'), { target: { value: 'Demo@12345' } });
      fireEvent.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    }

    it('บัญชีใหม่ไม่มีสิทธิ์เข้าหน้าเดิม = ไปหน้าแรก', async () => {
      renderWithDestination('/settings');
      await signInAs(['job:execute']);

      expect(await screen.findByText('หน้าแรก')).toBeInTheDocument();
      expect(screen.queryByText('หน้าตั้งค่าระบบ')).not.toBeInTheDocument();
      expect(useAuthStore.getState().notice).toBeNull();
    });

    it('บัญชีที่มีสิทธิ์เข้าหน้าเดิมก็ไปหน้าแรก', async () => {
      renderWithDestination('/settings');
      await signInAs(['settings:manage']);

      expect(await screen.findByText('หน้าแรก')).toBeInTheDocument();
      expect(screen.queryByText('หน้าตั้งค่าระบบ')).not.toBeInTheDocument();
      expect(useAuthStore.getState().notice).toBeNull();
    });

    it('บัญชีที่เข้าสู่ระบบอยู่แล้วเมื่อเปิดหน้า Login จะไปหน้าแรก', async () => {
      useAuthStore.getState().setAuth('token', SESSION_USER);
      renderWithDestination('/settings');

      expect(await screen.findByText('หน้าแรก')).toBeInTheDocument();
      expect(screen.queryByText('หน้าตั้งค่าระบบ')).not.toBeInTheDocument();
    });

    it('goes home when the router state contains a non-string destination', async () => {
      renderWithDestination(42);
      await signInAs(['settings:manage']);

      expect(await screen.findByText('หน้าแรก')).toBeInTheDocument();
      expect(useAuthStore.getState().notice).toBeNull();
    });
  });

  describe('SSO edge paths', () => {
    const ssoButton = () => screen.findByRole('button', { name: /เข้าสู่ระบบด้วยบัญชีองค์กร/ });

    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    });

    it('กลับมาจาก Microsoft แต่ไม่มีผลลัพธ์ = กลับสู่หน้าปกติโดยไม่แลก token', async () => {
      vi.mocked(completeAzureSignIn).mockResolvedValue(null);
      asReturningFromAzure();

      renderLogin();

      expect(await ssoButton()).toBeEnabled();
      expect(completeAzureSignIn).toHaveBeenCalledWith(SSO_ENABLED.sso);
      expect(authApi.loginWithAzure).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('Microsoft ไม่ตอบภายใน 30 วินาที = กลับสู่หน้าปกติโดยไม่แลก token', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      vi.mocked(completeAzureSignIn).mockImplementation(() => new Promise(() => {}));
      asReturningFromAzure();

      renderLogin();
      await act(() => vi.advanceTimersByTimeAsync(30_000));
      vi.useRealTimers();

      expect(await ssoButton()).toBeEnabled();
      expect(authApi.loginWithAzure).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('แลก token ไม่สำเร็จและล้าง MSAL cache ไม่ได้ = ยังแสดงข้อความ error', async () => {
      vi.mocked(completeAzureSignIn).mockResolvedValue({ idToken: 'id-token' } as never);
      vi.mocked(authApi.loginWithAzure).mockRejectedValue(
        apiRejection(401, { message: 'บัญชีถูกระงับ' }),
      );
      vi.mocked(clearAzureSession).mockRejectedValue(new Error('cache locked'));
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      asReturningFromAzure();

      renderLogin();

      expect(await screen.findByRole('alert')).toHaveTextContent('บัญชีถูกระงับ');
      expect(clearAzureSession).toHaveBeenCalledWith(SSO_ENABLED.sso);
    });

    it('ใน production ไม่เขียน error ของ SSO ลง console', async () => {
      vi.stubEnv('DEV', false);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.mocked(completeAzureSignIn).mockRejectedValue({ errorCode: 'server_error' });
      asReturningFromAzure();

      renderLogin();

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(consoleError).not.toHaveBeenCalled();
      consoleError.mockRestore();
    });

    it('ใน dev เขียน error ของ SSO ลง console เพื่อช่วย debug', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const cause = { errorCode: 'server_error' };
      vi.mocked(completeAzureSignIn).mockRejectedValue(cause);
      asReturningFromAzure();

      renderLogin();

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(consoleError).toHaveBeenCalledWith(expect.any(String), cause);
      consoleError.mockRestore();
    });

    it('ไปหน้า Microsoft ไม่ได้ภายใน 15 วินาที = แจ้งว่าเชื่อมต่อ Microsoft ไม่สำเร็จ', async () => {
      vi.mocked(startAzureSignIn).mockImplementation(() => new Promise(() => {}));
      renderLogin();
      const button = await ssoButton();

      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      fireEvent.click(button);
      await act(() => vi.advanceTimersByTimeAsync(15_000));
      vi.useRealTimers();

      expect(await screen.findByRole('alert')).toHaveTextContent(th['auth.ssoErrorMicrosoft']);
      expect(await ssoButton()).toBeEnabled();
    });

    it('เริ่ม redirect สำเร็จ = ค้างสถานะกำลังไปที่ Microsoft โดยไม่ขึ้น error', async () => {
      vi.mocked(startAzureSignIn).mockResolvedValue(undefined);
      renderLogin();

      fireEvent.click(await ssoButton());

      expect(await screen.findByText('กำลังไปที่ Microsoft…')).toBeInTheDocument();
      expect(startAzureSignIn).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('ผู้ใช้ยกเลิกตอนเริ่ม SSO = ไม่ขึ้นข้อความ error และกดใหม่ได้', async () => {
      vi.mocked(startAzureSignIn).mockRejectedValue({ errorCode: 'user_cancelled' });
      renderLogin();

      fireEvent.click(await ssoButton());

      await waitFor(() => expect(startAzureSignIn).toHaveBeenCalled());
      expect(await ssoButton()).toBeEnabled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });
});

