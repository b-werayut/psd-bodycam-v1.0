import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { translate } from '@/i18n/translate';
import type { TranslationKey } from '@/i18n/locales/th';
import { formatDateTime } from '@/lib/time';
import { deferred } from '@/test/deferred';
import { watchTableScroll } from '@/test/tableScroll';
import { UsersPage } from './UsersPage';
import { apiError, renderWithProviders, signIn, signOut } from './testUtils';
import type { UserQuery, UserRow } from './users.api';

function renderUsersPage(path = '/users') {
  return renderWithProviders(
    <MemoryRouter initialEntries={[path]}>
      <UsersPage />
    </MemoryRouter>,
  );
}

vi.mock('@/lib/apiClient', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const t = (key: TranslationKey, params?: Record<string, string | number>) =>
  translate('th', key, params);

it.each(['cancel', 'escape'] as const)('returns keyboard focus to Add after closing the user dialog with %s', async (method) => {
  signIn(['users:read', 'users:manage']);
  renderUsersPage();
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
  ssoEnabled: true,
  bookingEmployeeRef: null,
  employeeCode: null,
  mobileAccess: null, passwordSetup: null, hasPassword: false,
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
  it('filters by account role across pages and preserves the search when switching filters', async () => {
    signIn(['users:read']);
    const mobileRows = Array.from({ length: 51 }, (_, index) => row({
      id: `${100 + index}`,
      username: `mobile${index}`,
      employeeCode: `EMP-${30000 + index}`,
      roleCode: 'TEAM_LEADER',
      roleName: 'หัวหน้าทีม',
      mobileAccess: {
        state: 'pending', boundDeviceCount: 0, lastBoundAt: null, lastSelfResetAt: null,
        selfServiceLocked: false, pendingActivationRequestId: null,
      },
    }));
    const allRows = [...ROWS, ...mobileRows];
    vi.mocked(api.get).mockImplementation((url, config) => {
      if (url !== '/users') return Promise.reject(new Error(`unmocked GET ${url}`));
      const params = config?.params as UserQuery | undefined;
      if (!params) throw new Error('Missing user query');
      const { page, pageSize, accountType, q } = params;
      const filtered = allRows.filter((user) =>
        (!accountType || (accountType === 'mobile') === (user.roleCode === 'TEAM_LEADER')) &&
        (!q || user.username.includes(q) || user.employeeCode?.includes(q)),
      );
      return Promise.resolve({ data: {
        data: filtered.slice((page - 1) * pageSize, page * pageSize),
        page, pageSize, total: filtered.length,
      } });
    });
    renderUsersPage();
    const filters = within(screen.getByRole('tablist', { name: t('users.filter.label') }));
    expect(filters.getByRole('tab', { name: t('users.filter.all') })).toHaveAttribute('aria-selected', 'true');
    await screen.findByText('field1');
    const nextPage = () => screen.getByRole('button', {
      name: t('common.pagination.nextPage', { label: t('users.tableCaption') }),
    });
    await userEvent.click(nextPage());
    await screen.findByText('mobile50');

    await userEvent.click(filters.getByRole('tab', { name: 'Mobile' }));
    await screen.findByText('mobile0');
    expect(screen.queryByText('field1')).not.toBeInTheDocument();
    expect(screen.getByText(t('users.summary', { shown: 50, total: 51 }))).toBeInTheDocument();
    expect(filters.getByRole('tab', { name: 'Mobile' })).toHaveAttribute('aria-selected', 'true');
    expect(api.get).toHaveBeenCalledWith('/users', { params: { page: 1, pageSize: 50, accountType: 'mobile' } });
    await userEvent.click(nextPage());
    await screen.findByText('mobile50');
    expect(screen.getByText(t('users.summary', { shown: 1, total: 51 }))).toBeInTheDocument();

    await userEvent.type(screen.getByRole('searchbox', { name: t('users.search') }), '30050');
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/users', {
      params: { page: 1, pageSize: 50, accountType: 'mobile', q: '30050' },
    }));
    await userEvent.click(filters.getByRole('tab', { name: t('users.filter.web') }));
    await screen.findByRole('status', { name: t('users.filteredEmpty') });
    expect(api.get).toHaveBeenCalledWith('/users', {
      params: { page: 1, pageSize: 50, accountType: 'web', q: '30050' },
    });
    await userEvent.click(filters.getByRole('tab', { name: t('users.filter.all') }));
    await screen.findByText('mobile50');
    expect(api.get).toHaveBeenCalledWith('/users', { params: { page: 1, pageSize: 50, q: '30050' } });
    await userEvent.clear(screen.getByRole('searchbox', { name: t('users.search') }));
    await screen.findByText('field1');
    await userEvent.click(filters.getByRole('tab', { name: t('users.filter.web') }));
    await screen.findByText(t('users.summary', { shown: 2, total: 2 }));
    expect(screen.getByText('field1')).toBeInTheDocument();
    expect(screen.getByText('admin1')).toBeInTheDocument();
    expect(screen.queryByText('mobile0')).not.toBeInTheDocument();
  });

  it('renders envelope rows and paginates', async () => {
    signIn(['users:read']);
    mockGets(120);
    renderUsersPage();

    expect(await screen.findByText('field1')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      t('users.column.username'),
      t('users.column.name'),
      t('users.column.role'),
      t('users.column.accessStatus'),
      t('users.column.email'),
      t('users.column.phone'),
      t('users.column.azure'),
      t('users.column.sso'),
      t('users.column.statusLastLogin'),
    ]);
    expect(within(screen.getByText('field1').closest('tr')!).getByText('0812345678')).toBeInTheDocument();
    expect(screen.getByText(t('users.summary', { shown: 2, total: 120 }))).toBeInTheDocument();
    const toFirstRow = watchTableScroll(screen.getByRole('table'));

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
    expect(toFirstRow).toHaveBeenCalledExactlyOnceWith({ top: 0 });
  });

  it('goes back to the last page with accounts when the open page has become empty', async () => {
    signIn(['users:read']);
    let total = 51;
    vi.mocked(api.get).mockImplementation((url, config) => {
      if (url !== '/users') return Promise.reject(new Error(`unmocked GET ${url}`));
      const page = (config?.params as UserQuery).page;
      if (page === 2) total = 50;
      return Promise.resolve({ data: { data: page === 1 ? ROWS : [], page, pageSize: 50, total } });
    });
    renderUsersPage();
    await screen.findByText('field1');
    await userEvent.click(screen.getByRole('button', {
      name: t('common.pagination.nextPage', { label: t('users.tableCaption') }),
    }));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/users', { params: { page: 2, pageSize: 50 } }));
    expect(await screen.findByText('field1')).toBeInTheDocument();
    expect(screen.queryByText(t('users.empty'))).not.toBeInTheDocument();
  });

  it('shows only device count and last binding time for mobile accounts regardless of the Booking ref', async () => {
    signIn(['users:read']);
    const boundAt = '2026-11-01T12:00:00Z';
    const mobileAccess = {
      state: 'active' as const, boundDeviceCount: 2, lastBoundAt: boundAt,
      lastSelfResetAt: '2026-12-15T12:00:00Z', selfServiceLocked: true, pendingActivationRequestId: '12',
    };
    const leaders = [
      row({ id: '21', username: 'lead_missing', roleCode: 'TEAM_LEADER', roleName: 'หัวหน้าทีม', mobileAccess }),
      row({ id: '22', username: 'lead_linked', roleCode: 'TEAM_LEADER', roleName: 'หัวหน้าทีม', bookingEmployeeRef: 'EMP-2', mobileAccess }),
      row({ id: '23', username: 'operator_plain' }),
    ];
    vi.mocked(api.get).mockImplementation((url: string) =>
      url === '/users'
        ? Promise.resolve({ data: { data: leaders, page: 1, pageSize: 50, total: 3 } })
        : Promise.reject(new Error(`unmocked GET ${url}`)),
    );
    renderUsersPage();

    const missing = (await screen.findByText('lead_missing')).closest('tr')!;
    const cells = within(missing).getAllByRole('cell');
    expect(cells[2]).toHaveTextContent(/^หัวหน้าทีม$/);
    const expectedBadges = [t('users.mobile.active', { count: 2 }), t('users.mobile.lastBound', { time: formatDateTime(boundAt, 'th') })];
    expect(Array.from(cells[3]!.querySelectorAll('[data-tone]'), (badge) => badge.textContent)).toEqual(expectedBadges);
    expect(within(cells[8]!).getByText(t('users.status.active'))).toBeInTheDocument();
    const linkedCell = within(screen.getByText('lead_linked').closest('tr')!).getAllByRole('cell')[3]!;
    expect(Array.from(linkedCell.querySelectorAll('[data-tone]'), (badge) => badge.textContent)).toEqual(expectedBadges);
    expect(within(screen.getByText('operator_plain').closest('tr')!).getAllByRole('cell')[3]).toHaveTextContent(/^—$/);
  });

  it('marks a team leader who has no phone number to verify with', async () => {
    signIn(['users:read']);
    mockUsers([
      row({ id: '21', username: 'lead_without', roleCode: 'TEAM_LEADER', roleName: 'หัวหน้าทีม' }),
      row({ id: '22', username: 'lead_dash', roleCode: 'TEAM_LEADER', roleName: 'หัวหน้าทีม', phone: '-' }),
      row({ id: '23', username: 'lead_with', roleCode: 'TEAM_LEADER', roleName: 'หัวหน้าทีม', phone: '0812345678' }),
      row({ id: '24', username: 'operator_without' }),
    ]);
    renderUsersPage();
    await screen.findByText('lead_without');
    const phoneOf = (username: string) => within(screen.getByText(username).closest('tr')!).getAllByRole('cell')[5]!;
    for (const username of ['lead_without', 'lead_dash']) {
      expect(within(phoneOf(username)).getByText(t('users.phoneMissing'))).toHaveAttribute('data-tone', 'warning');
    }
    expect(phoneOf('lead_with')).toHaveTextContent(/^0812345678$/);
    expect(phoneOf('operator_without')).toHaveTextContent(/^—$/);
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
    renderUsersPage();
    expect(await screen.findByText('5/11/69 00:30')).toBeInTheDocument();
  });

  it('keeps one Add button in the toolbar when the user list is empty', async () => {
    signIn(['users:read', 'users:manage']);
    vi.mocked(api.get).mockImplementation((url: string) =>
      url === '/users'
        ? Promise.resolve({ data: { data: [], page: 1, pageSize: 50, total: 0 } })
        : Promise.reject(new Error(`unmocked GET ${url}`)),
    );
    renderUsersPage();

    await screen.findByRole('status', { name: t('users.empty') });
    expect(screen.getAllByRole('button', { name: t('users.newButton') })).toHaveLength(1);
    const toolbar = screen.getByRole('toolbar', { name: t('users.toolbar') });
    expect(within(toolbar).getByRole('button', { name: t('users.newButton') })).toHaveClass(
      'bg-primary',
    );
  });

  it('shows no management tools to a read-only viewer', async () => {
    signIn(['dashboard:view'], { roleCode: 'VIEWER' });
    renderUsersPage();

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
    renderUsersPage();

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
    renderUsersPage();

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
    renderUsersPage();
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
    renderUsersPage();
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
    renderUsersPage();

    await screen.findByText('field1');
    await userEvent.click(screen.getByRole('button', { name: t('users.newButton') }));
    const dialog = await screen.findByRole('dialog');

    await userEvent.type(within(dialog).getByLabelText(t('users.form.username')), 'Field1');
    await userEvent.type(within(dialog).getByLabelText(t('users.form.firstName')), 'ซ้ำ');
    await waitFor(() =>
      expect(within(dialog).getByRole('option', { name: 'เจ้าหน้าที่' })).toBeInTheDocument(),
    );
    await userEvent.selectOptions(within(dialog).getByLabelText(t('users.form.role')), 'OPERATOR');
    await userEvent.type(within(dialog).getByLabelText(t('users.form.employeeCode')), 'EMP-1');
    await userEvent.click(within(dialog).getByRole('button', { name: t('users.form.create') }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/users', {
        username: 'field1',
        firstName: 'ซ้ำ', lastName: '',
        roleCode: 'OPERATOR',
        employeeCode: 'EMP-1',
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
    renderUsersPage();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(t('common.loadFailed'))).toBeInTheDocument();
    expect(within(alert).getByText(message)).toBeInTheDocument();
    expect(screen.queryByText(t('common.checkConnection'))).toBeNull();
  });

  it('titles the page like its menu item', async () => {
    signIn(['users:read']);
    renderUsersPage();
    expect(
      await screen.findByRole('heading', { level: 1, name: t('navigation.users') }),
    ).toHaveTextContent('ผู้ใช้ระบบ');
  });

  it('the user form asks only for account fields and a role', async () => {
    signIn(['users:read', 'users:manage']);
    renderUsersPage();
    await screen.findByText('field1');
    await userEvent.click(screen.getByRole('button', { name: t('users.newButton') }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getAllByRole('combobox')).toEqual([
      within(dialog).getByLabelText(t('users.form.role')),
    ]);
  });

  it('shows the roles tab to roles:manage', async () => {
    signIn(['users:read', 'roles:manage']);
    renderUsersPage();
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
    mockUsers([row({ email: null, status: 9, azureLinked: true, ssoEnabled: false, availableActions: undefined })]);
    renderUsersPage();

    const tr = (await screen.findByText('field1')).closest('tr')!;
    const cells = within(tr).getAllByRole('cell');
    for (const index of [3, 4, 5]) expect(cells[index]).toHaveTextContent(/^—$/);
    expect(within(tr).getByText('9').closest('[data-tone]')).toHaveAttribute('data-tone', 'neutral');
    expect(within(tr).getByText(t('users.sso.disabled')).closest('[data-tone]')).toHaveAttribute('data-tone', 'warning');
    expect(within(tr).getByText(t('users.azure.linked')).closest('[data-tone]')).toHaveAttribute(
      'data-tone',
      'success',
    );
    expect(within(tr).queryByRole('switch')).not.toBeInTheDocument();
  });

  it('disables SSO in its own column with confirmation, and re-enables it directly', async () => {
    signIn(['users:read', 'users:manage']);
    const user = row({ azureLinked: true, hasPassword: true, passwordSetup: { state: 'pending', expiresAt: '2026-12-30T00:00:00.000Z', requestedAt: null } });
    const another = row({ id: '8', username: 'field2', ssoEnabled: false });
    mockUsers([user, another]);
    vi.mocked(api.patch).mockImplementation(async (_url, payload) => {
      user.ssoEnabled = (payload as { ssoEnabled: boolean }).ssoEnabled;
      return { data: { ...user } };
    });
    renderUsersPage();

    const toggle = await screen.findByRole('switch', { name: t('users.sso.toggleLabel', { name: user.username }) });
    const anotherToggle = screen.getByRole('switch', { name: t('users.sso.toggleLabel', { name: another.username }) });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(toggle);
    const dialog = await screen.findByRole('dialog', { name: t('users.sso.disableTitle') });
    expect(dialog).toHaveTextContent(t('users.sso.disableBody', { name: user.username }));
    expect(dialog).not.toHaveTextContent(t('users.sso.noPassword'));
    await userEvent.click(within(dialog).getByRole('button', { name: t('common.cancel') }));
    expect(api.patch).not.toHaveBeenCalled();
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole('button', { name: t('users.sso.disableConfirm') }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/users/7', { ssoEnabled: false }));
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    expect(anotherToggle).toHaveAttribute('aria-checked', 'false');
    expect(within(toggle.closest('tr')!).getByText(t('users.azure.linked'))).toBeInTheDocument();
    await waitFor(() => expect(toggle).not.toHaveAttribute('aria-disabled', 'true'));
    await userEvent.click(toggle);
    await waitFor(() => expect(api.patch).toHaveBeenLastCalledWith('/users/7', { ssoEnabled: true }));
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect(anotherToggle).toHaveAttribute('aria-checked', 'false');
    expect(api.patch).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('warns when the account has no password and preserves the switch on failure', async () => {
    signIn(['users:read', 'users:manage']);
    mockUsers([row({ azureLinked: true, passwordSetup: null })]);
    vi.mocked(api.patch).mockRejectedValue(apiError(409, { code: 'CONFLICT', message: 'เปลี่ยนสิทธิ์ไม่ได้' }));
    renderUsersPage();
    const toggle = await screen.findByRole('switch');
    await userEvent.click(toggle);
    const dialog = await screen.findByRole('dialog', { name: t('users.sso.disableTitle') });
    expect(dialog).toHaveTextContent(t('users.sso.noPassword'));
    await userEvent.click(within(dialog).getByRole('button', { name: t('users.sso.disableConfirm') }));
    expect(await screen.findByRole('alert')).toHaveTextContent('เปลี่ยนสิทธิ์ไม่ได้');
    expect(api.patch).toHaveBeenCalledWith('/users/7', { ssoEnabled: false });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
  });

  it('ignores clicks on SSO switches while another SSO change is pending', async () => {
    signIn(['users:read', 'users:manage']);
    const user = row({ azureLinked: true, ssoEnabled: false });
    const another = row({ id: '8', username: 'field2', azureLinked: true });
    mockUsers([user, another]);
    const pending = deferred<{ data: UserRow }>();
    vi.mocked(api.patch).mockReturnValueOnce(pending.promise);
    renderUsersPage();

    const toggle = await screen.findByRole('switch', { name: t('users.sso.toggleLabel', { name: user.username }) });
    const anotherToggle = screen.getByRole('switch', { name: t('users.sso.toggleLabel', { name: another.username }) });
    expect(toggle).toBeEnabled();
    expect(anotherToggle).toBeEnabled();
    await userEvent.click(toggle);
    await waitFor(() => expect(anotherToggle).toHaveAttribute('aria-disabled', 'true'));
    expect(toggle).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(toggle);
    fireEvent.click(anotherToggle);
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(api.patch).toHaveBeenCalledWith('/users/7', { ssoEnabled: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    user.ssoEnabled = true;
    pending.resolve({ data: user });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    await waitFor(() => expect(anotherToggle).not.toHaveAttribute('aria-disabled', 'true'));
  });

  it.each([false, true])('blocks SSO changes for an unlinked Microsoft account with stored ssoEnabled=%s', async (ssoEnabled) => {
    signIn(['users:read', 'users:manage']);
    mockUsers([row({ azureLinked: false, ssoEnabled })]);
    renderUsersPage();

    const toggle = await screen.findByRole('switch');
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(toggle).toHaveAttribute('title', t('users.sso.linkRequired'));
    await userEvent.click(toggle);

    expect(api.patch).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('offers the delete menu without an access action and the access menu without delete', async () => {
    signIn(['users:read', 'users:manage']);
    mockUsers([
      row({ availableActions: ['delete'] }),
      row({ id: '8', username: 'field2', availableActions: ['suspend'] }),
    ]);
    renderUsersPage();

    await screen.findByText('field1');
    expect(screen.queryByRole('button', { name: t('users.editUser', { name: 'field1' }) })).toBeNull();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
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
    renderUsersPage();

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
    renderUsersPage();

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
    renderUsersPage();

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
    renderUsersPage();

    await screen.findByText('field1');
    await userEvent.click(
      screen.getByRole('button', { name: t('users.editUser', { name: 'field1' }) }),
    );
    const dialog = await screen.findByRole('dialog', { name: t('users.form.editTitle') });
    expect(within(dialog).getByLabelText(t('users.form.username'))).toHaveValue('field1');
    expect(within(dialog).queryByRole('switch')).not.toBeInTheDocument();
  });

  it('searches after typing, back to page 1, and shows the filtered empty state', async () => {
    signIn(['users:read']);
    vi.mocked(api.get).mockImplementation((_url, config) => {
      const params = config?.params as { q?: string; page: number };
      return params.q
        ? Promise.resolve({ data: { data: [], page: 1, pageSize: 50, total: 0 } })
        : Promise.resolve({ data: { data: ROWS, page: params.page, pageSize: 50, total: 120 } });
    });
    renderUsersPage();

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
    renderUsersPage();

    await userEvent.click(await screen.findByRole('button', { name: t('common.retry') }));
    expect(await screen.findByText('field1')).toBeInTheDocument();
  });
});

describe('UsersPage mobile access', () => {
  const leader = row({
    id: '21',
    username: 'lead1',
    roleCode: 'TEAM_LEADER',
    roleName: 'หัวหน้าทีม',
    bookingEmployeeRef: 'BK-1',
    employeeCode: 'EMP-0002',
    mobileAccess: {
      state: 'pending',
      boundDeviceCount: 0,
      lastBoundAt: null,
      lastSelfResetAt: null,
      selfServiceLocked: true,
      pendingActivationRequestId: '15',
    },
    availableActions: ['edit', 'suspend', 'delete', 'reset-access', 'unlock-self-service'],
  });

  it('shows reset access only for TEAM_LEADER rows', async () => {
    signIn(['users:read', 'users:manage']);
    mockUsers([leader, row({})]);
    vi.mocked(api.post).mockResolvedValue({ data: leader });
    renderUsersPage();

    const tr = (await screen.findByText('lead1')).closest('tr')!;
    expect(within(tr).getAllByRole('cell')[3]).toHaveTextContent(new RegExp(`^${t('users.mobile.pending')}$`));
    expect(within(tr).getByText('EMP-0002')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: t('users.moreActions', { name: 'field1' }) }));
    await screen.findByRole('menuitem', { name: t('users.suspendUser', { name: 'field1' }) });
    expect(screen.queryByRole('menuitem', { name: t('users.resetAccess', { name: 'field1' }) })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: t('users.unlockSelfService', { name: 'field1' }) })).toBeNull();
    await userEvent.keyboard('{Escape}');

    const dialog = await openMenuItem('users.resetAccess', 'lead1');
    expect(within(dialog).getByText(t('users.resetAccessConfirmBody', { name: 'lead1' }))).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: t('users.resetAccessConfirmLabel') }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/users/21/reset-access'));
    expect(await screen.findByText(t('users.resetAccessToast'))).toBeInTheDocument();
  });

  it('shows whether each team leader uses the app', async () => {
    signIn(['users:read']);
    const access = leader.mobileAccess!;
    mockUsers([
      { ...leader, id: '31', username: 'lead-active', mobileAccess: { ...access, state: 'active', boundDeviceCount: 2, selfServiceLocked: false, pendingActivationRequestId: null } },
      { ...leader, id: '32', username: 'lead-unbound', mobileAccess: { ...access, state: 'unbound', selfServiceLocked: false, pendingActivationRequestId: null } },
    ]);
    renderUsersPage();

    const activeRow = (await screen.findByText('lead-active')).closest('tr')!;
    const cells = within(activeRow).getAllByRole('cell');
    expect(cells[2]).toHaveTextContent(/^หัวหน้าทีม$/);
    expect(within(cells[3]!).getByText(t('users.mobile.active', { count: 2 }))).toBeInTheDocument();
    expect(within(activeRow).queryByText(t('users.mobile.unbound'))).toBeNull();
    const unboundRow = screen.getByText('lead-unbound').closest('tr')!;
    expect(within(unboundRow).getByText(t('users.mobile.unbound'))).toBeInTheDocument();
    expect(within(unboundRow).queryByText(t('users.mobile.pending'))).toBeNull();
  });

  it('opens the linked phones dialog only from rows that offer manage-devices', async () => {
    signIn(['users:read', 'users:manage']);
    const manager = { ...leader, availableActions: [...leader.availableActions, 'manage-devices' as const] };
    mockUsers([manager, row({})]);
    const listUsers = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation((url: string) =>
      url === '/users/21/devices' ? Promise.resolve({ data: { data: [] } }) : listUsers(url),
    );
    renderUsersPage();

    await screen.findByText('field1');
    await userEvent.click(screen.getByRole('button', { name: t('users.moreActions', { name: 'field1' }) }));
    await screen.findByRole('menuitem', { name: t('users.suspendUser', { name: 'field1' }) });
    expect(screen.queryByRole('menuitem', { name: t('users.devices.menu', { name: 'field1' }) })).toBeNull();
    await userEvent.keyboard('{Escape}');

    const dialog = await openMenuItem('users.devices.menu', 'lead1');
    expect(dialog).toHaveAccessibleName(t('users.devices.title', { name: 'lead1' }));
    expect(await within(dialog).findByText(t('users.devices.empty'))).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: t('common.close') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('lists the everyday tools first and the ones that cut access last, apart from each other', async () => {
    signIn(['users:read', 'users:manage']);
    mockUsers([{ ...leader, availableActions: [...leader.availableActions, 'manage-devices' as const] }, row({})]);
    renderUsersPage();
    const openMenuOf = async (name: string) => {
      await userEvent.click(await screen.findByRole('button', { name: t('users.moreActions', { name }) }));
      const menu = await screen.findByRole('menu');
      return Array.from(menu.querySelectorAll('[role="menuitem"], [role="separator"]'), (item) =>
        item.getAttribute('role') === 'separator' ? '—' : item.getAttribute('aria-label') ?? item.textContent);
    };

    expect(await openMenuOf('lead1')).toEqual([
      t('users.devices.menu', { name: 'lead1' }),
      t('users.unlockSelfService', { name: 'lead1' }),
      '—',
      t('users.suspendUser', { name: 'lead1' }),
      t('users.resetAccess', { name: 'lead1' }),
      t('users.deleteUser', { name: 'lead1' }),
    ]);
    await userEvent.keyboard('{Escape}');
    expect(await openMenuOf('field1')).toEqual([
      '—',
      t('users.suspendUser', { name: 'field1' }),
      t('users.deleteUser', { name: 'field1' }),
    ]);
    expect(screen.getByRole('separator')).toHaveClass('first:hidden', 'last:hidden');
  });

  it('unlocks self-service from the row menu', async () => {
    signIn(['users:read', 'users:manage']);
    mockUsers([leader]);
    vi.mocked(api.post).mockResolvedValue({ data: leader });
    renderUsersPage();

    await screen.findByText('lead1');
    await userEvent.click(screen.getByRole('button', { name: t('users.moreActions', { name: 'lead1' }) }));
    await userEvent.click(await screen.findByRole('menuitem', { name: t('users.unlockSelfService', { name: 'lead1' }) }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/users/21/unlock-self-service'));
    expect(await screen.findByText(t('users.unlockSelfServiceToast'))).toBeInTheDocument();
  });

  it('reports a failed reset access', async () => {
    signIn(['users:read', 'users:manage']);
    mockUsers([leader]);
    vi.mocked(api.post).mockRejectedValue(
      apiError(404, { statusCode: 404, code: 'NOT_FOUND', message: 'ไม่พบผู้ใช้', correlationId: 'c1' }),
    );
    renderUsersPage();

    const dialog = await openMenuItem('users.resetAccess', 'lead1');
    await userEvent.click(within(dialog).getByRole('button', { name: t('users.resetAccessConfirmLabel') }));
    expect((await screen.findAllByText(t('users.resetAccessFailed'))).length).toBeGreaterThan(0);
    expect(screen.getAllByText('ไม่พบผู้ใช้').length).toBeGreaterThan(0);
  });

  it('reports a failed self-service unlock', async () => {
    signIn(['users:read', 'users:manage']);
    mockUsers([leader]);
    vi.mocked(api.post).mockRejectedValue(
      apiError(404, { statusCode: 404, code: 'NOT_FOUND', message: 'ไม่พบผู้ใช้', correlationId: 'c1' }),
    );
    renderUsersPage();

    await screen.findByText('lead1');
    await userEvent.click(screen.getByRole('button', { name: t('users.moreActions', { name: 'lead1' }) }));
    await userEvent.click(await screen.findByRole('menuitem', { name: t('users.unlockSelfService', { name: 'lead1' }) }));
    expect((await screen.findAllByText(t('users.unlockSelfServiceFailed'))).length).toBeGreaterThan(0);
    expect(screen.getAllByText('ไม่พบผู้ใช้').length).toBeGreaterThan(0);
  });
});

describe('password setup codes', () => {
  const pending = row({
    id: '31',
    username: 'op9',
    passwordSetup: { state: 'pending', expiresAt: '2026-12-19T03:00:00.000Z', requestedAt: null },
    availableActions: ['edit', 'suspend', 'delete', 'issue-setup-code'],
  });
  const expired = row({
    id: '32',
    username: 'op10',
    passwordSetup: { state: 'expired', expiresAt: '2026-12-10T03:00:00.000Z', requestedAt: null },
    availableActions: ['edit', 'issue-setup-code'],
  });

  it('shows the pending and expired badges', async () => {
    signIn(['users:read', 'users:manage']);
    mockUsers([pending, expired, row({ passwordSetup: { state: 'set', expiresAt: null, requestedAt: null } })]);
    renderUsersPage();

    const pendingRow = (await screen.findByText('op9')).closest('tr')!;
    const cells = within(pendingRow).getAllByRole('cell');
    expect(cells[2]).toHaveTextContent(/^เจ้าหน้าที่$/);
    expect(within(cells[3]!).getByText(t('users.setup.pending'))).toBeInTheDocument();
    const expiredRow = screen.getByText('op10').closest('tr')!;
    expect(within(expiredRow).getByText(t('users.setup.expired'))).toBeInTheDocument();
    const setRow = screen.getByText('field1').closest('tr')!;
    expect(within(setRow).queryByText(t('users.setup.pending'))).toBeNull();
    expect(within(setRow).queryByText(t('users.setup.expired'))).toBeNull();
  });

  it('issues a code after confirming and shows it once', async () => {
    signIn(['users:read', 'users:manage']);
    mockUsers([pending, row({})]);
    vi.mocked(api.post).mockResolvedValue({ data: { setupCode: 'WXYZ-2345', setupCodeExpiresAt: '2026-12-19T03:00:00.000Z' } });
    renderUsersPage();

    await screen.findByText('field1');
    await userEvent.click(screen.getByRole('button', { name: t('users.moreActions', { name: 'field1' }) }));
    await screen.findByRole('menuitem', { name: t('users.suspendUser', { name: 'field1' }) });
    expect(screen.queryByRole('menuitem', { name: t('users.setup.issue', { name: 'field1' }) })).toBeNull();
    await userEvent.keyboard('{Escape}');

    const confirm = await openMenuItem('users.setup.issue', 'op9');
    expect(within(confirm).getByText(t('users.setup.issueConfirmBody', { name: 'op9' }))).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    await userEvent.click(within(confirm).getByRole('button', { name: t('users.setup.issueConfirmLabel') }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/users/31/setup-code'));
    const codeDialog = await screen.findByRole('dialog', { name: t('users.setup.dialogTitle') });
    expect(codeDialog).toHaveTextContent('WXYZ-2345');
    await userEvent.click(within(codeDialog).getByRole('button', { name: t('users.setup.done') }));
    await waitFor(() => expect(screen.queryByText('WXYZ-2345')).toBeNull());
  });

  it('reports a failed issue', async () => {
    signIn(['users:read', 'users:manage']);
    mockUsers([pending]);
    vi.mocked(api.post).mockRejectedValue(
      apiError(404, { statusCode: 404, code: 'NOT_FOUND', message: 'ไม่พบผู้ใช้', correlationId: 'c1' }),
    );
    renderUsersPage();

    const confirm = await openMenuItem('users.setup.issue', 'op9');
    await userEvent.click(within(confirm).getByRole('button', { name: t('users.setup.issueConfirmLabel') }));
    expect((await screen.findAllByText(t('users.setup.issueFailed'))).length).toBeGreaterThan(0);
    expect(screen.queryByRole('dialog', { name: t('users.setup.dialogTitle') })).toBeNull();
  });

  it('marks a requested account and issues its code from the requests panel', async () => {
    signIn(['users:read', 'users:manage']);
    const requested = row({
      id: '31',
      username: 'op9',
      passwordSetup: { state: 'set', expiresAt: null, requestedAt: '2026-12-17T03:00:00.000Z' },
      availableActions: ['edit', 'issue-setup-code'],
    });
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url === '/users') return Promise.resolve({ data: { data: [requested], page: 1, pageSize: 50, total: 1 } });
      if (url === '/roles') return Promise.resolve({ data: { data: ROLES, total: 2, reservedPermissions: RESERVED } });
      if (url === '/users/setup-code-requests')
        return Promise.resolve({
          data: [{ userId: '31', username: 'op9', displayName: 'Op Nine', roleName: 'เจ้าหน้าที่', requestedAt: '2026-12-17T03:00:00.000Z' }],
        });
      return Promise.reject(new Error(`unmocked GET ${url}`));
    });
    vi.mocked(api.post).mockResolvedValue({ data: { setupCode: 'WXYZ-2345', setupCodeExpiresAt: '2026-12-19T03:00:00.000Z' } });
    renderUsersPage();

    const userRow = (await screen.findByRole('cell', { name: 'op9' })).closest('tr')!;
    expect(within(userRow).getByText(t('users.setupRequest.badge'))).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: `${t('users.tab.requests')} 1` }));
    const panel = await screen.findByRole('region', { name: t('users.setupRequest.title', { count: 1 }) });
    await userEvent.click(within(panel).getByRole('button', { name: t('users.setup.issue', { name: 'op9' }) }));
    const confirm = await screen.findByRole('dialog');
    expect(within(confirm).getByText(t('users.setup.issueConfirmBody', { name: 'op9' }))).toBeInTheDocument();
    await userEvent.click(within(confirm).getByRole('button', { name: t('users.setup.issueConfirmLabel') }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/users/31/setup-code'));
    expect(await screen.findByRole('dialog', { name: t('users.setup.dialogTitle') })).toHaveTextContent('WXYZ-2345');
  });
});

describe('requests tab', () => {
  it('is hidden without users:manage and ignores ?tab=requests', async () => {
    signIn(['users:read']);
    renderUsersPage('/users?tab=requests');

    await screen.findByText('field1');
    expect(screen.queryByRole('tab', { name: new RegExp(t('users.tab.requests')) })).toBeNull();
    expect(screen.getByRole('tab', { name: t('users.tab.users') })).toHaveAttribute('aria-selected', 'true');
  });

  it('opens from ?tab=requests and shows an empty state without requests', async () => {
    signIn(['users:read', 'users:manage']);
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url === '/users') return Promise.resolve({ data: { data: ROWS, page: 1, pageSize: 50, total: 2 } });
      if (url === '/roles') return Promise.resolve({ data: { data: ROLES, total: 2, reservedPermissions: RESERVED } });
      if (url === '/users/activation-requests') return Promise.resolve({ data: { data: [], awaitingCode: [] } });
      if (url === '/users/setup-code-requests') return Promise.resolve({ data: [] });
      return Promise.reject(new Error(`unmocked GET ${url}`));
    });
    renderUsersPage('/users?tab=requests');

    expect(await screen.findByRole('tab', { name: t('users.tab.requests') })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText(t('users.requests.empty'))).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: t('users.tab.users') }));
    expect(await screen.findByText('field1')).toBeInTheDocument();
  });

  it('does not announce an empty queue while a request source is loading or failed', async () => {
    signIn(['users:read', 'users:manage']);
    const pending = deferred<{ data: never[] }>();
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url === '/users') return Promise.resolve({ data: { data: ROWS, page: 1, pageSize: 50, total: 2 } });
      if (url === '/users/activation-requests') return Promise.resolve({ data: { data: [], awaitingCode: [] } });
      if (url === '/users/setup-code-requests') return pending.promise;
      return Promise.reject(new Error(`unmocked GET ${url}`));
    });
    renderUsersPage('/users?tab=requests');
    expect(screen.queryByText(t('users.requests.empty'))).toBeNull();
    pending.reject(new Error('Offline'));
    expect(await screen.findByRole('button', { name: t('common.retry') })).toBeInTheDocument();
    expect(screen.queryByText(t('users.requests.empty'))).toBeNull();
  });

  it.each([
    ['/users/activation-requests', '/users/setup-code-requests'],
    ['/users/setup-code-requests', '/users/activation-requests'],
  ])('retries only the request source that failed (%s)', async (failedUrl, healthyUrl) => {
    signIn(['users:read', 'users:manage']);
    let offline = true;
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url === failedUrl && offline) return Promise.reject(new Error('Offline'));
      if (url === '/users') return Promise.resolve({ data: { data: ROWS, page: 1, pageSize: 50, total: 2 } });
      if (url === '/users/activation-requests') return Promise.resolve({ data: { data: [], awaitingCode: [] } });
      if (url === '/users/setup-code-requests') return Promise.resolve({ data: [] });
      return Promise.reject(new Error(`unmocked GET ${url}`));
    });
    const callsTo = (target: string) => vi.mocked(api.get).mock.calls.filter(([url]) => url === target).length;
    renderUsersPage('/users?tab=requests');
    const retry = await screen.findByRole('button', { name: t('common.retry') });
    await waitFor(() => expect(callsTo(healthyUrl)).toBe(1));
    const failedCalls = callsTo(failedUrl);

    offline = false;
    await userEvent.click(retry);

    expect(await screen.findByText(t('users.requests.empty'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('common.retry') })).toBeNull();
    expect(callsTo(failedUrl)).toBe(failedCalls + 1);
    expect(callsTo(healthyUrl)).toBe(1);
  });

  it('counts activation and setup code requests on the tab', async () => {
    signIn(['users:read', 'users:manage']);
    const activation = {
      id: '15',
      userId: '7',
      displayName: 'สมชาย ใจดี',
      employeeCode: 'EMP-0002',
      phoneMasked: '081xxxx678',
      deviceName: 'Pixel 8',
      platform: 1,
      createdAt: '2026-12-15T13:00:00.000Z',
    };
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url === '/users') return Promise.resolve({ data: { data: ROWS, page: 1, pageSize: 50, total: 2 } });
      if (url === '/roles') return Promise.resolve({ data: { data: ROLES, total: 2, reservedPermissions: RESERVED } });
      if (url === '/users/activation-requests') return Promise.resolve({ data: { data: [activation], awaitingCode: [] } });
      if (url === '/users/setup-code-requests')
        return Promise.resolve({
          data: [{ userId: '31', username: 'op9', displayName: 'Op Nine', roleName: 'เจ้าหน้าที่', requestedAt: '2026-12-17T03:00:00.000Z' }],
        });
      return Promise.reject(new Error(`unmocked GET ${url}`));
    });
    renderUsersPage();

    await userEvent.click(await screen.findByRole('tab', { name: `${t('users.tab.requests')} 2` }));
    expect(await screen.findByText('สมชาย ใจดี')).toBeInTheDocument();
    expect(screen.getByText('Op Nine')).toBeInTheDocument();
  });

  it('opens the roles tab from ?tab=roles', async () => {
    signIn(['users:read']);
    renderUsersPage('/users?tab=roles');

    expect(await screen.findByRole('tab', { name: t('users.tab.roles') })).toHaveAttribute('aria-selected', 'true');
  });
});
