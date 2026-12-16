import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { translate } from '@/i18n/translate';
import type { TranslationKey } from '@/i18n/locales/th';
import { api } from '@/lib/apiClient';
import { apiError, renderWithProviders, signIn, signOut } from '../testUtils';
import { ActivationRequestsPanel } from './ActivationRequestsPanel';

vi.mock('@/lib/apiClient', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const t = (key: TranslationKey, params?: Record<string, string | number>) => translate('th', key, params);

const REQUEST = {
  id: '15',
  userId: '7',
  displayName: 'สมชาย ใจดี',
  employeeCode: 'EMP-0002',
  phoneMasked: '081xxxx678',
  deviceName: 'Pixel 8',
  platform: 1,
  createdAt: '2026-12-15T13:00:00.000Z',
};

let pending = [REQUEST];

beforeEach(() => {
  pending = [REQUEST];
  vi.mocked(api.get).mockImplementation((url: string) =>
    url === '/users/activation-requests'
      ? Promise.resolve({ data: { data: pending } })
      : Promise.reject(new Error(`unmocked GET ${url}`)),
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

describe('ActivationRequestsPanel', () => {
  it('approves and refetches', async () => {
    signIn(['users:read', 'users:manage']);
    renderWithProviders(<ActivationRequestsPanel />);

    expect(await screen.findByRole('region', { name: t('users.activation.title', { count: 1 }) })).toBeInTheDocument();
    const item = (await screen.findByText('สมชาย ใจดี')).closest('li')!;
    expect(within(item).getByText('EMP-0002')).toBeInTheDocument();
    expect(within(item).getByText('081xxxx678')).toBeInTheDocument();
    expect(within(item).getByText('Pixel 8')).toBeInTheDocument();

    await userEvent.click(within(item).getByRole('button', { name: t('users.activation.approve', { name: 'สมชาย ใจดี' }) }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/users/activation-requests/15/approve'));
    await waitFor(() => expect(screen.queryByText('สมชาย ใจดี')).not.toBeInTheDocument());
    expect(await screen.findByText(t('users.activation.approvedToast'))).toBeInTheDocument();
  });

  it('rejects after confirm', async () => {
    signIn(['users:read', 'users:manage']);
    renderWithProviders(<ActivationRequestsPanel />);

    await userEvent.click(await screen.findByRole('button', { name: t('users.activation.reject', { name: 'สมชาย ใจดี' }) }));
    expect(api.post).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: t('users.activation.rejectConfirmLabel') }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/users/activation-requests/15/reject'));
    expect(await screen.findByText(t('users.activation.rejectedToast'))).toBeInTheDocument();
  });

  it('shows dashes for missing identity fields and reports a failed decision', async () => {
    pending = [{ ...REQUEST, employeeCode: null, phoneMasked: null, deviceName: null }] as never;
    vi.mocked(api.post).mockRejectedValue(
      apiError(409, { statusCode: 409, code: 'STATE_CONFLICT', message: 'คำขอนี้ถูกจัดการแล้ว', correlationId: 'c1' }),
    );
    signIn(['users:read', 'users:manage']);
    renderWithProviders(<ActivationRequestsPanel />);

    const item = (await screen.findByText('สมชาย ใจดี')).closest('li')!;
    expect(within(item).getAllByText('—')).toHaveLength(3);
    await userEvent.click(within(item).getByRole('button', { name: t('users.activation.approve', { name: 'สมชาย ใจดี' }) }));
    expect(await screen.findByText(t('users.activation.failed'))).toBeInTheDocument();
    expect(screen.getByText('คำขอนี้ถูกจัดการแล้ว')).toBeInTheDocument();
  });

  it('hidden without users:manage', async () => {
    signIn(['users:read']);
    renderWithProviders(<ActivationRequestsPanel />);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.get).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: /^คำขอเปิดใช้งาน/ })).toBeNull();
  });

  it('renders nothing when there is no request', async () => {
    pending = [];
    signIn(['users:read', 'users:manage']);
    renderWithProviders(<ActivationRequestsPanel />);

    await waitFor(() => expect(api.get).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole('region', { name: /^คำขอเปิดใช้งาน/ })).toBeNull();
  });
});
