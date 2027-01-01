import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Dialog } from '@/components/ui/dialog';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { th } from '@/i18n/locales/th';
import { useAuthStore, type AuthUser } from '@/stores/authStore';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AppHeader } from './AppHeader';

const blankFallback = vi.hoisted(() => ({ on: false }));

vi.mock('@/i18n/useLanguage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/i18n/useLanguage')>();
  return {
    useLanguage: () => {
      const context = actual.useLanguage();
      if (!blankFallback.on) return context;
      return {
        ...context,
        t: (key: Parameters<typeof context.t>[0], params?: Parameters<typeof context.t>[1]) =>
          key === 'header.userFallback' ? '' : context.t(key, params),
      };
    },
  };
});
vi.mock('@/features/auth/auth.api', () => ({ authApi: { logout: vi.fn() } }));

function renderHeader() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <LanguageProvider>
        <ThemeProvider>
          <MemoryRouter>
            <Dialog>
              <AppHeader />
            </Dialog>
          </MemoryRouter>
        </ThemeProvider>
      </LanguageProvider>
    </QueryClientProvider>,
  );
}

function userMenuButton() {
  return screen.getByRole('button', { name: /^เมนูผู้ใช้/ });
}

function setUser(user: AuthUser | null) {
  useAuthStore.setState({ accessToken: user ? 'token' : null, user });
}

const baseUser: AuthUser = {
  id: 'u1',
  username: 'viewer9',
  firstName: '',
  lastName: '',
  email: '   ',
  roleCode: 'VIEWER',
  roleName: '',
  permissions: [],
};

afterEach(() => {
  blankFallback.on = false;
  vi.useRealTimers();
  vi.restoreAllMocks();
  setUser(null);
});

describe('AppHeader', () => {
  it('names its menu, theme and language buttons without opening a hint', () => {
    setUser(baseUser);
    renderHeader();
    for (const name of [th['header.openMenu'], th['theme.switchToDark'], th['language.thaiSelected'], th['language.switchToEnglish']]) {
      expect(screen.getByRole('button', { name })).not.toHaveAttribute('data-tooltip');
    }
  });

  it('falls back to a generic name, dash email and empty role without a user', () => {
    renderHeader();
    const button = userMenuButton();
    expect(button).toHaveAttribute('aria-label', 'เมนูผู้ใช้ ');
    expect(within(button).getByText(th['header.userFallback'])).toBeInTheDocument();
    expect(within(button).getByText('-')).toBeInTheDocument();
    expect(within(button).getByText(Array.from(th['header.userFallback'])[0])).toBeInTheDocument();
  });

  it('uses the username, role code and dash when name, role name and email are blank', async () => {
    setUser(baseUser);
    renderHeader();
    const button = userMenuButton();
    expect(within(button).getByText('viewer9')).toBeInTheDocument();
    expect(within(button).getByText('V')).toBeInTheDocument();
    expect(within(button).getByText('-')).toBeInTheDocument();

    fireEvent.keyDown(button, { key: 'Enter' });
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('VIEWER')).toBeInTheDocument();
  });

  it('offers change password only to accounts with a password', async () => {
    setUser({ ...baseUser, hasPassword: true });
    const first = renderHeader();
    fireEvent.keyDown(userMenuButton(), { key: 'Enter' });
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText(th['header.changePassword'])).toBeInTheDocument();
    first.unmount();

    setUser({ ...baseUser, hasPassword: false });
    renderHeader();
    fireEvent.keyDown(userMenuButton(), { key: 'Enter' });
    const second = await screen.findByRole('menu');
    expect(within(second).queryByText(th['header.changePassword'])).not.toBeInTheDocument();
  });

  it('opens the change password dialog from the user menu', async () => {
    setUser({ ...baseUser, hasPassword: true });
    renderHeader();
    fireEvent.keyDown(userMenuButton(), { key: 'Enter' });
    const menu = await screen.findByRole('menu');
    fireEvent.click(within(menu).getByText(th['header.changePassword']));
    expect(await screen.findByRole('heading', { name: th['auth.change.title'] })).toBeInTheDocument();
  });

  it('shows a question mark avatar when no display name is available', () => {
    blankFallback.on = true;
    renderHeader();
    expect(within(userMenuButton()).getByText('?')).toBeInTheDocument();
  });

  it('only offers a mobile navigation trigger, without desktop collapse controls', () => {
    renderHeader();
    expect(screen.getByRole('button', { name: th['header.openMenu'] })).toHaveClass('lg:hidden');
    expect(screen.queryByRole('button', { name: th['header.expandSidebar'] })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: th['header.collapseSidebar'] })).not.toBeInTheDocument();
  });

  it('the clock ticks every 30 seconds, refreshes on focus and stops on unmount', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-11-04T03:00:00.000Z'));
    const clearInterval = vi.spyOn(window, 'clearInterval');
    const removeListener = vi.spyOn(window, 'removeEventListener');
    const { unmount } = renderHeader();
    const clock = screen.getByRole('timer');
    expect(clock).toHaveTextContent('10:00');

    vi.setSystemTime(new Date('2026-11-04T03:05:00.000Z'));
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(clock).toHaveTextContent('10:05');

    vi.setSystemTime(new Date('2026-11-04T04:20:00.000Z'));
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(clock).toHaveTextContent('11:20');

    unmount();
    expect(clearInterval).toHaveBeenCalled();
    expect(removeListener).toHaveBeenCalledWith('focus', expect.any(Function));
  });
});
