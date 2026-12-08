import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { en } from '@/i18n/locales/en';
import { th, type TranslationKey } from '@/i18n/locales/th';
import { translate } from '@/i18n/translate';
import { api } from '@/lib/apiClient';
import { groupPermissions, PERMISSION_CATALOG } from '../permissionCatalog';
import { renderWithProviders, signIn, signOut } from '../testUtils';
import { RolePermissionsPanel } from './RolePermissionsPanel';

vi.mock('@/lib/apiClient', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const t = (key: TranslationKey, params?: Record<string, string | number>) =>
  translate('th', key, params);

beforeEach(() => {
  signIn(['roles:manage']);
  vi.mocked(api.put).mockReset();
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/roles')
      return Promise.resolve({
        data: {
          data: [
            { id: '1', code: 'SUPER_ADMIN', name: 'ผู้ดูแลระบบ', isSystem: true },
            { id: '2', code: 'OPERATOR', name: 'เจ้าหน้าที่', isSystem: true },
          ],
          total: 2,
          reservedPermissions: ['audit:view', 'settings:manage', 'roles:manage'],
        },
      });
    if (url === '/roles/2/permissions')
      return Promise.resolve({ data: { data: ['dashboard:view', 'users:read'], total: 2 } });
    return Promise.reject(new Error(`unmocked GET ${url}`));
  });
});
afterEach(signOut);

const cell = (code: string, role: string) =>
  screen.getByRole('checkbox', { name: t('users.roles.cell', { permission: code, role }) });

describe('PERMISSION_CATALOG', () => {
  it('is exactly the 25 codes of the reduced menu, in matrix order', () => {
    expect(PERMISSION_CATALOG).toEqual([
      'dashboard:view',
      'tracking:view',
      'tracking:history',
      'tracking:export',
      'work-orders:read',
      'work-orders:edit-note',
      'booking:read',
      'booking:refresh',
      'devices:read',
      'org:read',
      'org:manage',
      'users:read',
      'users:manage',
      'roles:manage',
      'streaming:view-live',
      'streaming:live-wall',
      'streaming:talk',
      'playback:view',
      'evidence:export',
      'evidence:download',
      'notifications:read',
      'alerts:view',
      'alerts:manage',
      'audit:view',
      'settings:manage',
    ]);
  });

  it('has a th and en label for every resource group, and no label without a group', () => {
    const resources = groupPermissions().map((g) => g.resource);
    for (const dict of [th, en]) {
      const labelled = Object.keys(dict)
        .filter((key) => key.startsWith('users.resource.'))
        .map((key) => key.slice('users.resource.'.length));
      expect(labelled.sort()).toEqual([...resources].sort());
    }
  });
});

describe('RolePermissionsPanel', () => {
  it('explains permission codes in plain language for visual and assistive navigation', async () => {
    renderWithProviders(<RolePermissionsPanel readOnly />);
    const talk = await screen.findByRole('checkbox', { name: t('users.roles.cell', { permission: 'streaming:talk', role: 'เจ้าหน้าที่' }) });
    expect(screen.getByText('พูดคุยผ่านกล้อง')).toBeInTheDocument();
    expect(talk).toHaveAccessibleDescription('พูดคุยผ่านกล้อง');
  });
  it('shows each resource group under its label (org reads as employees)', async () => {
    renderWithProviders(<RolePermissionsPanel readOnly={false} />);
    await screen.findByRole('checkbox', {
      name: t('users.roles.cell', { permission: 'dashboard:view', role: 'เจ้าหน้าที่' }),
    });
    expect(screen.getByRole('cell', { name: 'พนักงาน' })).toBeInTheDocument();
    for (const group of groupPermissions()) {
      expect(
        screen.getByRole('cell', { name: t(`users.resource.${group.resource}` as TranslationKey) }),
      ).toBeInTheDocument();
    }
  });

  it('lists all catalog permissions and locks the SUPER_ADMIN column with a reason', async () => {
    renderWithProviders(<RolePermissionsPanel readOnly={false} />);
    await screen.findByRole('checkbox', {
      name: t('users.roles.cell', { permission: 'dashboard:view', role: 'เจ้าหน้าที่' }),
    });

    expect(screen.getAllByRole('checkbox')).toHaveLength(PERMISSION_CATALOG.length * 2);
    for (const code of PERMISSION_CATALOG) {
      const admin = cell(code, 'ผู้ดูแลระบบ');
      expect(admin).toBeDisabled();
      expect(admin).toBeChecked();
    }
    const adminHeader = screen.getByRole('columnheader', { name: 'ผู้ดูแลระบบ' });
    expect(adminHeader).toHaveAccessibleDescription(t('users.roles.adminReadOnly'));
    expect(screen.getByText(t('users.roles.adminReadOnly'))).toBeVisible();
    expect(cell('dashboard:view', 'เจ้าหน้าที่')).toBeChecked();
    expect(cell('audit:view', 'เจ้าหน้าที่')).not.toBeChecked();
  });

  it('saves the checked codes of the edited role', async () => {
    vi.mocked(api.put).mockResolvedValue({ data: {} });
    renderWithProviders(<RolePermissionsPanel readOnly={false} />);
    await screen.findByRole('checkbox', {
      name: t('users.roles.cell', { permission: 'dashboard:view', role: 'เจ้าหน้าที่' }),
    });

    const save = screen.getByRole('button', { name: t('users.roles.save') });
    expect(save).toBeDisabled();

    await userEvent.click(cell('alerts:view', 'เจ้าหน้าที่'));
    await userEvent.click(cell('dashboard:view', 'เจ้าหน้าที่'));
    await userEvent.click(save);

    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith('/roles/2/permissions', {
        permissions: ['users:read', 'alerts:view'],
      }),
    );
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(t('users.roles.savedToast'))).toBeInTheDocument();
  });

  it('locks the reserved permissions for non-SUPER_ADMIN roles, with a reason', async () => {
    renderWithProviders(<RolePermissionsPanel readOnly={false} />);
    await screen.findByRole('checkbox', {
      name: t('users.roles.cell', { permission: 'dashboard:view', role: 'เจ้าหน้าที่' }),
    });
    for (const code of ['audit:view', 'settings:manage', 'roles:manage']) {
      expect(cell(code, 'เจ้าหน้าที่')).toBeDisabled();
    }
    expect(screen.getAllByText(t('users.permissions.reservedHint'))).toHaveLength(3);
    expect(cell('alerts:view', 'เจ้าหน้าที่')).toBeEnabled();
  });

  it('a stray reserved grant from the server is never sent back', async () => {
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url === '/roles')
        return Promise.resolve({
          data: {
            data: [{ id: '2', code: 'OPERATOR', name: 'เจ้าหน้าที่', isSystem: true }],
            total: 1,
            reservedPermissions: ['audit:view', 'settings:manage', 'roles:manage'],
          },
        });
      return Promise.resolve({ data: { data: ['dashboard:view', 'audit:view'], total: 2 } });
    });
    vi.mocked(api.put).mockResolvedValue({ data: {} });
    renderWithProviders(<RolePermissionsPanel readOnly={false} />);
    await userEvent.click(
      await screen.findByRole('checkbox', {
        name: t('users.roles.cell', { permission: 'alerts:view', role: 'เจ้าหน้าที่' }),
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: t('users.roles.save') }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith('/roles/2/permissions', {
        permissions: ['dashboard:view', 'alerts:view'],
      }),
    );
  });

  it('read-only: every box disabled, no save button, a hint instead', async () => {
    renderWithProviders(<RolePermissionsPanel readOnly />);
    await screen.findByRole('checkbox', {
      name: t('users.roles.cell', { permission: 'dashboard:view', role: 'เจ้าหน้าที่' }),
    });
    for (const box of screen.getAllByRole('checkbox')) expect(box).toBeDisabled();
    expect(screen.queryByRole('button', { name: t('users.roles.save') })).toBeNull();
    expect(screen.getByText(t('users.permissions.readOnlyHint'))).toBeInTheDocument();
  });

  it('shows only the viewer hint when the API omits the SUPER_ADMIN role', async () => {
    signIn([]);
    vi.mocked(api.get).mockResolvedValueOnce({
      data: {
        data: [{ id: '2', code: 'OPERATOR', name: 'เจ้าหน้าที่', isSystem: true }],
        total: 1,
        reservedPermissions: [],
      },
    });
    renderWithProviders(<RolePermissionsPanel readOnly />);

    expect(await screen.findByRole('columnheader', { name: 'เจ้าหน้าที่' })).toBeVisible();
    expect(screen.getByText(t('users.permissions.readOnlyHint'))).toBeVisible();
    expect(screen.queryByText(t('users.roles.adminReadOnly'))).not.toBeInTheDocument();
  });
});

describe('RolePermissionsPanel failures', () => {
  it('shows the server message when saving fails', async () => {
    vi.mocked(api.put).mockRejectedValue(new Error('network down'));
    renderWithProviders(<RolePermissionsPanel readOnly={false} />);
    await screen.findByRole('checkbox', {
      name: t('users.roles.cell', { permission: 'dashboard:view', role: 'เจ้าหน้าที่' }),
    });

    await userEvent.click(cell('alerts:view', 'เจ้าหน้าที่'));
    await userEvent.click(screen.getByRole('button', { name: t('users.roles.save') }));

    const title = (await screen.findAllByText(t('users.roles.saveFailed'))).find((node) =>
      node.closest('[role="alert"][data-feedback-scope="page"]'),
    );
    expect(title).toBeDefined();
    expect(cell('alerts:view', 'เจ้าหน้าที่')).toBeChecked();
  });

  it('shows a load error and retries every query', async () => {
    const roles = vi.mocked(api.get).getMockImplementation()!;
    let failPermissions = true;
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url === '/roles/2/permissions' && failPermissions) {
        failPermissions = false;
        return Promise.reject(new Error('boom'));
      }
      return roles(url);
    });
    renderWithProviders(<RolePermissionsPanel readOnly={false} />);

    await userEvent.click(await screen.findByRole('button', { name: t('common.retry') }));
    expect(
      await screen.findByRole('checkbox', {
        name: t('users.roles.cell', { permission: 'dashboard:view', role: 'เจ้าหน้าที่' }),
      }),
    ).toBeChecked();
    expect(vi.mocked(api.get).mock.calls.filter(([url]) => url === '/roles').length).toBeGreaterThan(1);
  });
});
