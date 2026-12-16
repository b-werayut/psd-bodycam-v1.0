import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { translate } from '@/i18n/translate';
import type { TranslationKey } from '@/i18n/locales/th';
import { api } from '@/lib/apiClient';
import { apiError, renderWithProviders, signIn, signOut } from '../testUtils';
import { SetupCodeRequestsPanel } from './SetupCodeRequestsPanel';

vi.mock('@/lib/apiClient', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const t = (key: TranslationKey, params?: Record<string, string | number>) => translate('th', key, params);

const REQUEST = {
  userId: '7',
  username: 'op9',
  displayName: 'สมหญิง ดีใจ',
  roleName: 'ผู้ปฏิบัติงาน',
  requestedAt: '2026-12-17T03:00:00.000Z',
};

let pending: (typeof REQUEST)[] = [REQUEST];

beforeEach(() => {
  pending = [REQUEST];
  vi.mocked(api.get).mockImplementation((url: string) =>
    url === '/users/setup-code-requests' ? Promise.resolve({ data: pending }) : Promise.reject(new Error(`unmocked GET ${url}`)),
  );
  vi.mocked(api.post).mockImplementation(() => {
    pending = [];
    return Promise.resolve({ data: undefined });
  });
});

afterEach(() => {
  vi.clearAllMocks();
  signOut();
});

describe('SetupCodeRequestsPanel', () => {
  it('lists a request and hands the account to the issue flow', async () => {
    signIn(['users:read', 'users:manage']);
    const onIssue = vi.fn();
    renderWithProviders(<SetupCodeRequestsPanel issuing={false} onIssue={onIssue} />);

    expect(await screen.findByRole('region', { name: t('users.setupRequest.title', { count: 1 }) })).toBeInTheDocument();
    const item = screen.getByText('สมหญิง ดีใจ').closest('li')!;
    expect(within(item).getByText('op9')).toBeInTheDocument();
    expect(within(item).getByText('ผู้ปฏิบัติงาน')).toBeInTheDocument();

    await userEvent.click(within(item).getByRole('button', { name: t('users.setup.issue', { name: 'op9' }) }));
    expect(onIssue).toHaveBeenCalledWith({ id: '7', username: 'op9' });
  });

  it('dismisses after confirm and refetches', async () => {
    signIn(['users:read', 'users:manage']);
    renderWithProviders(<SetupCodeRequestsPanel issuing={false} onIssue={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: t('users.setupRequest.dismiss', { name: 'op9' }) }));
    expect(api.post).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: t('users.setupRequest.dismissShort') }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/users/setup-code-requests/7/dismiss'));
    expect(await screen.findByText(t('users.setupRequest.dismissedToast'))).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('สมหญิง ดีใจ')).not.toBeInTheDocument());
  });

  it('disables both buttons while a code is being issued', async () => {
    signIn(['users:read', 'users:manage']);
    renderWithProviders(<SetupCodeRequestsPanel issuing onIssue={vi.fn()} />);

    expect(await screen.findByRole('button', { name: t('users.setup.issue', { name: 'op9' }) })).toBeDisabled();
    expect(screen.getByRole('button', { name: t('users.setupRequest.dismiss', { name: 'op9' }) })).toBeDisabled();
  });

  it('shows the username when there is no name and reports a failed dismiss', async () => {
    pending = [{ ...REQUEST, displayName: '' }];
    vi.mocked(api.post).mockRejectedValue(
      apiError(404, { statusCode: 404, code: 'NOT_FOUND', message: 'ไม่พบคำขอ', correlationId: 'c1' }),
    );
    signIn(['users:read', 'users:manage']);
    renderWithProviders(<SetupCodeRequestsPanel issuing={false} onIssue={vi.fn()} />);

    expect(await screen.findAllByText('op9')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: t('users.setupRequest.dismiss', { name: 'op9' }) }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: t('users.setupRequest.dismissShort') }));
    expect(await screen.findByText(t('users.setupRequest.failed'))).toBeInTheDocument();
    expect(screen.getByText('ไม่พบคำขอ')).toBeInTheDocument();
  });

  it('hidden without users:manage', async () => {
    signIn(['users:read']);
    renderWithProviders(<SetupCodeRequestsPanel issuing={false} onIssue={vi.fn()} />);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.get).not.toHaveBeenCalled();
  });

  it('renders nothing when there is no request', async () => {
    pending = [];
    signIn(['users:read', 'users:manage']);
    renderWithProviders(<SetupCodeRequestsPanel issuing={false} onIssue={vi.fn()} />);

    await waitFor(() => expect(api.get).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole('region', { name: /^คำขอรหัสตั้งค่า/ })).toBeNull();
  });
});
