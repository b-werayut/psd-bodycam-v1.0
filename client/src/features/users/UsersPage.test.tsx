import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { translate } from '@/i18n/translate';
import type { TranslationKey } from '@/i18n/locales/th';
import { UsersPage } from './UsersPage';
import { apiError, renderWithProviders, signIn, signOut } from './testUtils';
import type { UserRow } from './users.api';

vi.mock('@/lib/apiClient', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const t = (key: TranslationKey, params?: Record<string, string | number>) =>
  translate('th', key, params);

it.each(['cancel', 'escape'] as const)('returns keyboard focus to Add after closing the user dialog with %s', async (method) => {
  signIn(['users:read', 'users:manage']);
  renderWithProviders(<UsersPage />);
  const trigger = await screen.findByRole('button', { name: t('users.newButton') });
  await userEvent.click(trigger);
  await screen.findByRole('dialog');
  if (method === 'escape') await userEvent.keyboard('{Escape}');
  else await userEvent.click(screen.getByRole('button', { name: t('common.cancel') }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await waitFor(() => expect(trigger).toHaveFocus());
});

const row = (over: Partial<UserRow>): UserRow => ({
  id: '7',
  username: 'field1',
  firstName: 'ช่างภาคสนาม', lastName: '',
  email: 'field1@psd.test',
  phone: null,
  roleId: '2',
  roleCode: 'OPERATOR',
  roleName: 'เจ้าหน้าที่',
  status: 1,
  lastLoginAt: null,
  azureLinked: false,
  bookingEmployeeRef: null,
  availableActions: ['edit', 'suspend', 'delete'],
  ...over,
});

const ROWS = [
  row({ phone: '0812345678' }),
  row({
    id: '1',
    username: 'admin1',
    firstName: 'ผู้ดูแล', lastName: '',
    roleCode: 'SUPER_ADMIN',
    roleName: 'ผู้ดูแลระบบ',
    availableActions: ['edit'],
  }),
];

const RESERVED = ['audit:view', 'settings:manage', 'roles:manage'];

const ROLES = [
  { id: '1', code: 'SUPER_ADMIN', name: 'ผู้ดูแลระบบ', isSystem: true },
  { id: '2', code: 'OPERATOR', name: 'เจ้าหน้าที่', isSystem: true },
];

function mockGets(total = 2) {
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/users')
      return Promise.resolve({ data: { data: ROWS, page: 1, pageSize: 50, total } });
    if (url === '/roles')
      return Promise.resolve({ data: { data: ROLES, total: 2, reservedPermissions: RESERVED } });
    if (/^\/roles\/\d+\/permissions$/.test(url))
      return Promise.resolve({ data: { data: [], total: 0 } });
    return Promise.reject(new Error(`unmocked GET ${url}`));
  });
}

beforeEach(() => {
  vi.mocked(api.get).mockReset();
  vi.mocked(api.post).mockReset();
  vi.mocked(api.patch).mockReset();
  vi.mocked(api.put).mockReset();
  vi.mocked(api.delete).mockReset();
  mockGets();
});
afterEach(signOut);

describe('UsersPage', () => {
  it('renders envelope rows and paginates', async () => {
    signIn(['users:read']);
    mockGets(120);
    renderWithProviders(<UsersPage />);

    expect(await screen.findByText('field1')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      t('users.column.username'),
      t('users.column.name'),
      t('users.column.role'),
      t('users.column.email'),
      t('users.column.phone'),
      t('users.column.azure'),
      t('users.column.statusLastLogin'),
    ]);
    expect(within(screen.getByText('field1').closest('tr')!).getByText('0812345678')).toBeInTheDocument();
    expect(screen.getByText(t('users.summary', { shown: 2, total: 120 }))).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', {
        name: t('common.pagination.nextPage', { label: t('users.tableCaption') }),
      }),
    );
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith('/users', {
        params: { page: 2, pageSize: 50 },
      }),
    );
  });

  it('team leader without employee ref shows warning badge', async () => {
    signIn(['users:read']);
    const leaders = [
      row({ id: '21', username: 'lead_missing', roleCode: 'TEAM_LEADER', roleName: 'หัวหน้าทีม' }),
      row({ id: '22', username: 'lead_linked', roleCode: 'TEAM_LEADER', roleName: 'หัวหน้าทีม', bookingEmployeeRef: 'EMP-2' }),
      row({ id: '23', username: 'operator_plain' }),
    ];
    vi.mocked(api.get).mockImplementation((url: string) =>
      url === '/users'
        ? Promise.resolve({ data: { data: leaders, page: 1, pageSize: 50, total: 3 } })
        : Promise.reject(new Error(`unmocked GET ${url}`)),
    );
    renderWithProviders(<UsersPage />);

    const missing = (await screen.findByText('lead_missing')).closest('tr')!;
    expect(within(missing).getByText(t('users.employeeRefMissing'))).toBeInTheDocument();
    expect(within(screen.getByText('lead_linked').closest('tr')!).queryByText(t('users.employeeRefMissing'))).toBeNull();
    expect(within(screen.getByText('operator_plain').closest('tr')!).queryByText(t('users.employeeRefMissing'))).toBeNull();
  });

  it('shows the last login in Bangkok time', async () => {
    signIn(['users:read']);
    vi.mocked(api.get).mockImplementation((url: string) =>
      url === '/users'
        ? Promise.resolve({
            data: {
              data: [row({ lastLoginAt: '2026-11-04T17:30:00.000Z' })],
              page: 1,
              pageSize: 50,
              total: 1,
            },
          })
        : Promise.reject(new Error(`unmocked GET ${url}`)),
    );
    renderWithProviders(<UsersPage />);
    expect(await screen.findByText('5/11/69 00:30')).toBeInTheDocument();
  });

  it('empty state: its Add button is secondary (outline); the toolbar Add stays the one primary action', async () => {
    signIn(['users:read', 'users:manage']);
    vi.mocked(api.get).mockImplementation((url: string) =>
      url === '/users'
        ? Promise.resolve({ data: { data: [], page: 1, pageSize: 50, total: 0 } })
        : Promise.reject(new Error(`unmocked GET ${url}`)),
    );
    renderWithProviders(<UsersPage />);

    const empty = await screen.findByRole('status', { name: t('users.empty') });
    const emptyAdd = within(empty).getByRole('button', { name: t('users.newButton') });
    expect(emptyAdd).toHaveClass('border-input');
    expect(emptyAdd).not.toHaveClass('bg-primary');
    const toolbar = screen.getByRole('toolbar', { name: t('users.toolbar') });
    expect(within(toolbar).getByRole('button', { name: t('users.newButton') })).toHaveClass(
      'bg-primary',
    );
  });

  it('shows no management tools to a read-only viewer', async () => {
    signIn(['dashboard:view'], { roleCode: 'VIEWER' });
    renderWithProviders(<UsersPage />);

    await screen.findByText('field1');
    expect(screen.queryByRole('button', { name: t('users.editUser', { name: 'field1' }) })).toBeNull();
    expect(
      screen.queryByRole('button', { name: t('users.moreActions', { name: 'field1' }) }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: t('users.newButton') })).toBeNull();
    expect(screen.queryByRole('tab', { name: t('users.tab.roles') })).toBeNull();
  });

  it('suspends a user after confirmation and shows a success toast', async () => {
    signIn(['users:read', 'users:manage']);
    vi.mocked(api.patch).mockResolvedValue({ data: {} });
    renderWithProviders(<UsersPage />);

    await screen.findByText('field1');
    await userEvent.click(
      screen.getByRole('button', { name: t('users.moreActions', { name: 'field1' }) }),
    );
    await userEvent.click(
      await screen.findByRole('menuitem', { name: t('users.suspendUser', { name: 'field1' }) }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(api.patch).not.toHaveBeenCalled();
    await userEvent.click(
      within(dialog).getByRole('button', { name: t('users.suspendConfirmLabel') }),
    );

    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/users/7/access', { enabled: false }),
    );
    expect(await screen.findByText(t('users.suspendedToast'))).toBeInTheDocument();
  });

  it('shows only the row actions the server allows', async () => {
    signIn(['users:read', 'users:manage'], { id: '1' });
    renderWithProviders(<UsersPage />);

    await screen.findByText('admin1');
    expect(
      screen.getByRole('button', { name: t('users.editUser', { name: 'admin1' }) }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: t('users.moreActions', { name: 'admin1' }) }),
    ).toBeNull();

    await userEvent.click(
      screen.getByRole('button', { name: t('users.moreActions', { name: 'field1' }) }),
    );
    expect(
      await screen.findByRole('menuitem', { name: t('users.suspendUser', { name: 'field1' }) }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('menuitem', { name: t('users.deleteUser', { name: 'field1' }) }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: t('users.restoreUser', { name: 'field1' }) }),
    ).toBeNull();
  });

  it('offers restore (not suspend) when the server says so', async () => {
    signIn(['users:read', 'users:manage']);
    vi.mocked(api.get).mockImplementation((url: string) =>
      url === '/users'
        ? Promise.resolve({
            data: {
              data: [row({ status: 2, availableActions: ['edit', 'restore', 'delete'] })],
              page: 1,
              pageSize: 50,
              total: 1,
            },
          })
        : Promise.reject(new Error(`unmocked GET ${url}`)),
    );
    renderWithProviders(<UsersPage />);
    await screen.findByText('field1');
    await userEvent.click(
      screen.getByRole('button', { name: t('users.moreActions', { name: 'field1' }) }),
    );
    expect(
      await screen.findByRole('menuitem', { name: t('users.restoreUser', { name: 'field1' }) }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: t('users.suspendUser', { name: 'field1' }) }),
    ).toBeNull();
  });

  it('shows the roles tab read-only for users:read without roles:manage', async () => {
    signIn(['users:read', 'users:manage'], { roleCode: 'ADMIN' });
    renderWithProviders(<UsersPage />);
    await userEvent.click(await screen.findByRole('tab', { name: t('users.tab.roles') }));
    expect(await screen.findByText(t('users.permissions.readOnlyHint'))).toBeInTheDocument();
    const boxes = await screen.findAllByRole('checkbox');
    for (const box of boxes) expect(box).toBeDisabled();
    expect(screen.queryByRole('button', { name: t('users.roles.save') })).toBeNull();
  });

  it('shows the backend message under the username field on 409 USERNAME_TAKEN', async () => {
    signIn(['users:read', 'users:manage']);
    vi.mocked(api.post).mockRejectedValue(
      apiError(409, {
        statusCode: 409,
        code: 'USERNAME_TAKEN',
        message: 'ชื่อผู้ใช้นี้ถูกใช้แล้ว',
        correlationId: 'c1',
      }),
    );
    renderWithProviders(<UsersPage />);

    await screen.findByText('field1');
    await userEvent.click(screen.getByRole('button', { name: t('users.newButton') }));
    const dialog = await screen.findByRole('dialog');

    await userEvent.type(within(dialog).getByLabelText(t('users.form.username')), 'Field1');
    await userEvent.type(within(dialog).getByLabelText(t('users.form.firstName')), 'ซ้ำ');
    await waitFor(() =>
      expect(within(dialog).getByRole('option', { name: 'เจ้าหน้าที่' })).toBeInTheDocument(),
    );
    await userEvent.selectOptions(within(dialog).getByLabelText(t('users.form.role')), 'OPERATOR');
    await userEvent.type(within(dialog).getByLabelText(t('users.form.password')), 'Field1-Pass-12345');
    await userEvent.click(within(dialog).getByRole('button', { name: t('users.form.create') }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/users', {
        username: 'field1',
        firstName: 'ซ้ำ', lastName: '',
        roleCode: 'OPERATOR',
        password: 'Field1-Pass-12345',
      }),
    );
    const error = await waitFor(() => {
      const el = dialog.querySelector('#user-username-error');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(error).toHaveTextContent('ชื่อผู้ใช้นี้ถูกใช้แล้ว');
  });

  it('a 403 on the list shows the server message (not "check your connection")', async () => {
    signIn(['users:read']);
    const message = 'คุณไม่มีสิทธิ์ดูรายชื่อผู้ใช้';
    vi.mocked(api.get).mockImplementation((url: string) =>
      url === '/users'
        ? Promise.reject(
            apiError(403, { statusCode: 403, code: 'FORBIDDEN', message, correlationId: 'c3' }),
          )
        : Promise.reject(new Error(`unmocked GET ${url}`)),
    );
    renderWithProviders(<UsersPage />);

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(t('common.loadFailed'))).toBeInTheDocument();
    expect(within(alert).getByText(message)).toBeInTheDocument();
    expect(screen.queryByText(t('common.checkConnection'))).toBeNull();
  });

  it('titles the page like its menu item', async () => {
    signIn(['users:read']);
    renderWithProviders(<UsersPage />);
    expect(
      await screen.findByRole('heading', { level: 1, name: t('navigation.users') }),
    ).toHaveTextContent('ผู้ใช้ระบบ');
  });

  it('the user form asks only for account fields and a role', async () => {
    signIn(['users:read', 'users:manage']);
    renderWithProviders(<UsersPage />);
    await screen.findByText('field1');
    await userEvent.click(screen.getByRole('button', { name: t('users.newButton') }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getAllByRole('combobox')).toEqual([
      within(dialog).getByLabelText(t('users.form.role')),
    ]);
  });

  it('shows the roles tab to roles:manage', async () => {
    signIn(['users:read', 'roles:manage']);
    renderWithProviders(<UsersPage />);
    expect(await screen.findByRole('tab', { name: t('users.tab.roles') })).toBeInTheDocument();
  });
});

function mockUsers(users: UserRow[]) {
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url === '/users')
      return Promise.resolve({ data: { data: users, page: 1, pageSize: 50, total: users.length } });
    if (url === '/roles')
      return Promise.resolve({ data: { data: ROLES, total: 2, reservedPermissions: RESERVED } });
    return Promise.reject(new Error(`unmocked GET ${url}`));
  });
}

async function openMenuItem(name: TranslationKey, username = 'field1') {
  await screen.findByText(username);
  await userEvent.click(
    screen.getByRole('button', { name: t('users.moreActions', { name: username }) }),
  );
  await userEvent.click(await screen.findByRole('menuitem', { name: t(name, { name: username }) }));
  return screen.findByRole('dialog');
}

describe('UsersPage row details and actions', () => {
  it('renders fallbacks for missing email, unknown status and a linked Microsoft account', async () => {
    signIn(['users:read']);
    mockUsers([row({ email: null, status: 9, azureLinked: true, availableActions: undefined })]);
    renderWithProviders(<UsersPage />);

    const tr = (await screen.findByText('field1')).closest('tr')!;
    expect(within(tr).getAllByText('—')).toHaveLength(2);
    expect(within(tr).getByText('9').closest('[data-tone]')).toHaveAttribute('data-tone', 'neutral');
    expect(within(tr).getByText(t('users.azure.linked')).closest('[data-tone]')).toHaveAttribute(
      'data-tone',
      'success',
    );
  });

  it('offers the delete menu without an access action and the access menu without delete', async () => {
    signIn(['users:read', 'users:manage']);
    mockUsers([
      row({ availableActions: ['delete'] }),
      row({ id: '8', username: 'field2', availableActions: ['suspend'] }),
    ]);
    renderWithProviders(<UsersPage />);

    await screen.findByText('field1');
    expect(screen.queryByRole('button', { name: t('users.editUser', { name: 'field1' }) })).toBeNull();
    await userEvent.click(
      screen.getByRole('button', { name: t('users.moreActions', { name: 'field1' }) }),
    );
    expect(
      await screen.findByRole('menuitem', { name: t('users.deleteUser', { name: 'field1' }) }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: t('users.suspendUser', { name: 'field1' }) })).toBeNull();
    await userEvent.keyboard('{Escape}');

    await userEvent.click(
      screen.getByRole('button', { name: t('users.moreActions', { name: 'field2' }) }),
    );
    expect(
      await screen.findByRole('menuitem', { name: t('users.suspendUser', { name: 'field2' }) }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: t('users.deleteUser', { name: 'field2' }) })).toBeNull();
  });

  it('restores a suspended user after confirmation', async () => {
    signIn(['users:read', 'users:manage']);
    mockUsers([row({ status: 2, availableActions: ['restore'] })]);
    vi.mocked(api.patch).mockResolvedValue({ data: {} });
    renderWithProviders(<UsersPage />);

    const dialog = await openMenuItem('users.restoreUser');
    expect(within(dialog).getByText(t('users.restoreConfirmTitle'))).toBeInTheDocument();
    expect(within(dialog).getByText(t('users.restoreConfirmBody', { name: 'field1' }))).toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole('button', { name: t('users.restoreConfirmLabel') }),
    );

    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/users/7/access', { enabled: true }),
    );
    expect(await screen.findByText(t('users.restoredToast'))).toBeInTheDocument();
  });

  it('shows the server message on the page when changing access fails', async () => {
    signIn(['users:read', 'users:manage']);
    vi.mocked(api.patch).mockRejectedValue(
      apiError(409, { statusCode: 409, code: 'CONFLICT', message: 'ระงับไม่ได้', correlationId: 'c4' }),
    );
    renderWithProviders(<UsersPage />);

    const dialog = await openMenuItem('users.suspendUser');
    await userEvent.click(
      within(dialog).getByRole('button', { name: t('users.suspendConfirmLabel') }),
    );

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(t('users.accessFailed'))).toBeInTheDocument();
    expect(within(alert).getByText('ระงับไม่ได้')).toBeInTheDocument();
  });

  it('deletes a user after confirmation and clears an earlier error', async () => {
    signIn(['users:read', 'users:manage']);
    vi.mocked(api.delete)
      .mockRejectedValueOnce(
        apiError(409, { statusCode: 409, code: 'CONFLICT', message: 'ลบไม่ได้', correlationId: 'c5' }),
      )
      .mockResolvedValueOnce({ data: {} });
    renderWithProviders(<UsersPage />);

    let dialog = await openMenuItem('users.deleteUser');
    expect(within(dialog).getByText(t('users.deleteConfirm', { name: 'field1' }))).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: t('common.delete') }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(t('users.deleteFailed'))).toBeInTheDocument();
    expect(within(alert).getByText('ลบไม่ได้')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    dialog = await openMenuItem('users.deleteUser');
    await userEvent.click(within(dialog).getByRole('button', { name: t('common.delete') }));
    await waitFor(() => expect(api.delete).toHaveBeenLastCalledWith('/users/7'));
    expect(await screen.findByText(t('users.deletedToast'))).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('opens the edit dialog with the row values', async () => {
    signIn(['users:read', 'users:manage']);
    renderWithProviders(<UsersPage />);

    await screen.findByText('field1');
    await userEvent.click(
      screen.getByRole('button', { name: t('users.editUser', { name: 'field1' }) }),
    );
    const dialog = await screen.findByRole('dialog', { name: t('users.form.editTitle') });
    expect(within(dialog).getByLabelText(t('users.form.username'))).toHaveValue('field1');
  });

  it('searches after typing, back to page 1, and shows the filtered empty state', async () => {
    signIn(['users:read']);
    vi.mocked(api.get).mockImplementation((_url, config) => {
      const params = config?.params as { q?: string; page: number };
      return params.q
        ? Promise.resolve({ data: { data: [], page: 1, pageSize: 50, total: 0 } })
        : Promise.resolve({ data: { data: ROWS, page: params.page, pageSize: 50, total: 120 } });
    });
    renderWithProviders(<UsersPage />);

    await screen.findByText('field1');
    await userEvent.click(
      screen.getByRole('button', {
        name: t('common.pagination.nextPage', { label: t('users.tableCaption') }),
      }),
    );
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith('/users', { params: { page: 2, pageSize: 50 } }),
    );
    await userEvent.type(screen.getByLabelText(t('users.search')), '  nobody ');

    expect(await screen.findByText(t('users.filteredEmpty'))).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/users', {
      params: { page: 1, pageSize: 50, q: 'nobody' },
    });
  });

  it('retries loading the list from the error state', async () => {
    signIn(['users:read']);
    vi.mocked(api.get)
      .mockRejectedValueOnce(apiError(500, { statusCode: 500, code: 'X', message: 'พัง', correlationId: 'c6' }))
      .mockResolvedValue({ data: { data: ROWS, page: 1, pageSize: 50, total: 2 } });
    renderWithProviders(<UsersPage />);

    await userEvent.click(await screen.findByRole('button', { name: t('common.retry') }));
    expect(await screen.findByText('field1')).toBeInTheDocument();
  });
});
