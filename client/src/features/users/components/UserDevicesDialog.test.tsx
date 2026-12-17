import { QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { translate } from '@/i18n/translate';
import type { TranslationKey } from '@/i18n/locales/th';
import { api } from '@/lib/apiClient';
import { formatDateTime } from '@/lib/time';
import { apiError, renderWithProviders, signIn, signOut } from '../testUtils';
import type { UserDeviceRow } from '../userDevices.api';
import type { UserRow } from '../users.api';
import { UserDevicesDialog } from './UserDevicesDialog';

vi.mock('@/lib/apiClient', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const t = (key: TranslationKey, params?: Record<string, string | number>) => translate('th', key, params);

const USER = { id: '21', username: 'lead21' } as UserRow;
const PIXEL: UserDeviceRow = {
  id: '7',
  installationId: 'install-7',
  platform: 1,
  deviceName: 'Pixel 8',
  pushEnabled: false,
  isRevoked: false,
  lastSeenAt: '2026-12-17T03:00:00.000Z',
  createdAt: '2026-12-16T01:00:00.000Z',
  boundAt: '2026-12-16T02:00:00.000Z',
  pinLocked: true,
};
const IPHONE: UserDeviceRow = {
  ...PIXEL,
  id: '8',
  installationId: 'install-8',
  platform: 2,
  deviceName: null,
  pushEnabled: true,
  lastSeenAt: null,
  pinLocked: false,
};

let devices: UserDeviceRow[];

beforeEach(() => {
  devices = [PIXEL, IPHONE];
  signIn(['users:read', 'users:manage']);
  vi.mocked(api.get).mockImplementation((url: string) =>
    url === '/users/21/devices' ? Promise.resolve({ data: { data: devices } }) : Promise.reject(new Error(`unmocked GET ${url}`)),
  );
  vi.mocked(api.delete).mockImplementation(() => {
    devices = [IPHONE];
    return Promise.resolve({ data: { id: '7', revoked: true, revokedSessions: 1, revokedPushTokens: 0 } });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  signOut();
});

const rowOf = async (name: string) => (await screen.findByText(name)).closest('tr')!;

describe('UserDevicesDialog', () => {
  it('lists each bound phone with its platform, binding time, last use and warnings', async () => {
    renderWithProviders(<UserDevicesDialog user={USER} onClose={vi.fn()} />);

    expect(await screen.findByRole('dialog', { name: t('users.devices.title', { name: 'lead21' }) })).toBeInTheDocument();
    expect(screen.getByText(t('users.devices.description'))).toBeInTheDocument();
    const pixel = await rowOf('Pixel 8');
    expect(within(pixel).getByText('Android')).toBeInTheDocument();
    expect(within(pixel).getByText(formatDateTime(PIXEL.boundAt, 'th'))).toBeInTheDocument();
    expect(within(pixel).getByText(formatDateTime(PIXEL.lastSeenAt!, 'th'))).toBeInTheDocument();
    expect(within(pixel).getByText(t('users.devices.pinLocked'))).toBeInTheDocument();
    expect(within(pixel).getByText(t('users.devices.pushOff'))).toBeInTheDocument();

    const iphone = screen.getAllByText('iOS')[0].closest('tr')!;
    expect(within(iphone).getByText(t('users.devices.neverUsed'))).toBeInTheDocument();
    expect(within(iphone).queryByText(t('users.devices.pinLocked'))).not.toBeInTheDocument();
    expect(within(iphone).queryByText(t('users.devices.pushOff'))).not.toBeInTheDocument();
  });

  it('says so when no phone is bound', async () => {
    devices = [];
    renderWithProviders(<UserDevicesDialog user={USER} onClose={vi.fn()} />);
    expect(await screen.findByText(t('users.devices.empty'))).toBeInTheDocument();
  });

  it('offers a retry when the list fails to load', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(apiError(500, { message: 'boom' }));
    renderWithProviders(<UserDevicesDialog user={USER} onClose={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: t('common.retry') }));
    expect(await rowOf('Pixel 8')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it('revokes one phone after a destructive confirm, then refreshes the list and the users table', async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    renderWithProviders(<UserDevicesDialog user={USER} onClose={vi.fn()} />);

    await userEvent.click(
      within(await rowOf('Pixel 8')).getByRole('button', { name: t('users.devices.revokeDevice', { device: 'Pixel 8' }) }),
    );
    expect(api.delete).not.toHaveBeenCalled();
    const confirm = await screen.findByRole('dialog', { name: t('users.devices.confirmTitle') });
    expect(within(confirm).getByText(t('users.devices.confirmBody', { device: 'Pixel 8' }))).toBeInTheDocument();
    await userEvent.click(within(confirm).getByRole('button', { name: t('users.devices.confirmLabel') }));

    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/users/21/devices/7'));
    expect(await screen.findByText(t('users.devices.revokedToast'))).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Pixel 8')).not.toBeInTheDocument());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['users'] });
  });

  it('spins only on the phone being revoked and holds the other buttons until it ends', async () => {
    vi.mocked(api.delete).mockReturnValueOnce(new Promise(() => undefined));
    renderWithProviders(<UserDevicesDialog user={USER} onClose={vi.fn()} />);
    const pixelButton = within(await rowOf('Pixel 8')).getByRole('button', {
      name: t('users.devices.revokeDevice', { device: 'Pixel 8' }),
    });
    const iphoneButton = within(screen.getAllByText('iOS')[0].closest('tr')!).getByRole('button', {
      name: t('users.devices.revokeDevice', { device: 'iOS' }),
    });

    await userEvent.click(pixelButton);
    await userEvent.click(within(await screen.findByRole('dialog', { name: t('users.devices.confirmTitle') })).getByRole('button', { name: t('users.devices.confirmLabel') }));

    await waitFor(() => expect(pixelButton.querySelector('.animate-spin')).not.toBeNull());
    expect(pixelButton).toBeDisabled();
    expect(iphoneButton).toBeDisabled();
    expect(iphoneButton.querySelector('.animate-spin')).toBeNull();
  });

  it('shows the server message when the revoke fails and reloads the list', async () => {
    vi.mocked(api.delete).mockRejectedValueOnce(apiError(404, { code: 'USER_DEVICE_NOT_FOUND', message: 'ไม่พบเครื่องนี้' }));
    renderWithProviders(<UserDevicesDialog user={USER} onClose={vi.fn()} />);

    await userEvent.click(
      within(await rowOf('Pixel 8')).getByRole('button', { name: t('users.devices.revokeDevice', { device: 'Pixel 8' }) }),
    );
    await userEvent.click(within(await screen.findByRole('dialog', { name: t('users.devices.confirmTitle') })).getByRole('button', { name: t('users.devices.confirmLabel') }));

    expect(await screen.findByText(t('users.devices.revokeFailed'))).toBeInTheDocument();
    expect(screen.getByText('ไม่พบเครื่องนี้')).toBeInTheDocument();
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  });

  it('closes through the close button', async () => {
    const onClose = vi.fn();
    renderWithProviders(<UserDevicesDialog user={USER} onClose={onClose} />);
    await userEvent.click(await screen.findByRole('button', { name: t('common.close') }));
    expect(onClose).toHaveBeenCalled();
  });
});
