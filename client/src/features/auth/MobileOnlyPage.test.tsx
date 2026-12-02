import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, render, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { translate } from '@/i18n/translate';
import { resetRefreshState, waitForPendingRefresh } from '@/lib/apiClient';
import { resetQueryCache } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { authApi } from './auth.api';
import { MobileOnlyPage } from './MobileOnlyPage';

vi.mock('./auth.api', () => ({ authApi: { logout: vi.fn() } }));
vi.mock('@/lib/apiClient', () => ({
  resetRefreshState: vi.fn(),
  waitForPendingRefresh: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/lib/queryClient', () => ({ resetQueryCache: vi.fn() }));

const t = (key: Parameters<typeof translate>[1]) => translate('th', key);

function renderPage() {
  return render(
    <LanguageProvider>
      <ThemeProvider>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={['/work-orders']}>
            <Routes>
              <Route path="/login" element={<p>Login destination</p>} />
              <Route path="*" element={<MobileOnlyPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  vi.mocked(authApi.logout).mockReset().mockResolvedValue(undefined);
  vi.mocked(waitForPendingRefresh).mockResolvedValue(undefined);
  useAuthStore.setState({
    accessToken: 'token',
    user: {
      id: 'u9',
      username: 'lead',
      firstName: 'หัวหน้า',
      lastName: 'ทีม',
      email: null,
      roleCode: 'TEAM_LEADER',
      roleName: 'หัวหน้าทีม',
      permissions: ['work-orders:read'],
    },
  });
});
afterEach(() => {
  useAuthStore.setState({ accessToken: null, user: null });
});

describe('MobileOnlyPage', () => {
  it('tells the team leader to use the mobile app', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: t('auth.mobileOnly.title') })).toBeInTheDocument();
    expect(screen.getByText(t('auth.mobileOnly.description'))).toBeInTheDocument();
  });

  it('logout clears the session', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: t('auth.mobileOnly.logout') }));

    expect(await screen.findByText('Login destination')).toBeInTheDocument();
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(resetRefreshState).toHaveBeenCalledTimes(1);
    expect(resetQueryCache).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(authApi.logout).toHaveBeenCalledWith('token'));
  });
});
