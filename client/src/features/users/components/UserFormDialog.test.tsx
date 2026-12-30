import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AxiosError, type AxiosResponse } from 'axios';
import { api } from '@/lib/apiClient';
import { deferred } from '@/test/deferred';
import { renderWithProviders, signIn, signOut } from '../testUtils';
import { useAuthStore } from '@/stores/authStore';
import type { UserRow } from '../users.api';
import { emptyUserForm } from '../userForm';
import { UserFormDialog } from './UserFormDialog';
import { translate } from '@/i18n/translate';

vi.mock('@/lib/apiClient', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
}));

const account = (over: Partial<UserRow> = {}): UserRow => ({
  id: '7', username: 'somchai', firstName: 'สมชาย', lastName: 'ใจดี',
  email: 'somchai@example.test', phone: null, azureLinked: false, ssoEnabled: true, bookingEmployeeRef: null,
  employeeCode: null, mobileAccess: null, passwordSetup: null, hasPassword: false,
  roleId: '2', roleCode: 'OPERATOR', roleName: 'เจ้าหน้าที่',
  status: 1, lastLoginAt: null, availableActions: ['edit'], ...over,
});

beforeEach(() => {
  vi.mocked(api.get).mockReset().mockResolvedValue({ data: { data: [
    { id: '2', code: 'OPERATOR', name: 'เจ้าหน้าที่', isSystem: true },
    { id: '3', code: 'VIEWER', name: 'ผู้ดูข้อมูล', isSystem: true },
  ], total: 2 } });
  vi.mocked(api.patch).mockReset().mockResolvedValue({ data: account() });
  vi.mocked(api.post).mockReset().mockResolvedValue({ data: account({ id: '8' }) });
});
afterEach(signOut);

it.each([
  { id: 'user-firstname', value: '' },
  { id: 'user-email', value: 'invalid-email' },
])('focuses the first invalid field and does not save ($id)', async ({ id, value }) => {
  signIn(['users:manage']);
  const events = userEvent.setup();
  renderWithProviders(<UserFormDialog user={account()} onClose={vi.fn()} />);
  const input = document.getElementById(id)!;
  await events.clear(input);
  if (value) await events.type(input, value);
  await events.click(screen.getByRole('button', { name: /^บันทึก$/ }));
  expect(input).toHaveFocus();
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(api.patch).not.toHaveBeenCalled();
});

const rootPrefill = () => ({ ...emptyUserForm(), roleCode: 'SUPER_ADMIN' });

function renderPasswordForm(mode: 'create' | 'edit', onClose = vi.fn()) {
  signIn(['users:manage'], { roleCode: 'SUPER_ADMIN' });
  renderWithProviders(
    mode === 'edit'
      ? <UserFormDialog user={account({ roleCode: 'SUPER_ADMIN', roleName: 'ผู้ดูแลระบบ' })} onClose={onClose} />
      : <UserFormDialog prefill={rootPrefill()} onClose={onClose} />,
  );
}

describe('password visibility', () => {
  it.each(['create', 'edit'] as const)('toggles the %s password without clearing it or saving the form', async (mode) => {
    const events = userEvent.setup();
    const onClose = vi.fn();
    renderPasswordForm(mode, onClose);
    const password = document.getElementById('user-password')!;
    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveAttribute('aria-describedby', 'user-password-description');
    expect(screen.getByRole('button', { name: 'แสดงรหัสผ่าน' }).querySelector('.lucide-eye-off')).toBeInTheDocument();
    await events.type(password, 'sample-password');
    await events.click(screen.getByRole('button', { name: 'แสดงรหัสผ่าน' }));
    expect(password).toHaveAttribute('type', 'text');
    expect(password).toHaveValue('sample-password');

    const hide = screen.getByRole('button', { name: 'ซ่อนรหัสผ่าน' });
    expect(hide.querySelector('.lucide-eye')).toBeInTheDocument();
    hide.focus();
    await events.keyboard(' ');
    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveValue('sample-password');
    expect(api.post).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each(['create', 'edit'] as const)('updates the %s password counter when typing and clearing', async (mode) => {
    const events = userEvent.setup();
    renderPasswordForm(mode);
    const password = document.getElementById('user-password')!;
    expect(screen.getByText('0/200')).toBeInTheDocument();
    await events.type(password, 'sample-password');
    expect(screen.getByText('15/200')).toBeInTheDocument();
    await events.clear(password);
    expect(screen.getByText('0/200')).toBeInTheDocument();
    await events.paste('a'.repeat(201));
    expect(password).toHaveValue('a'.repeat(200));
    expect(screen.getByText('200/200')).toBeInTheDocument();
  });
});

describe('password requirement', () => {
  it('blocks creating a SUPER_ADMIN without a password', async () => {
    const events = userEvent.setup();
    renderPasswordForm('create');
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('label[for="user-password"]')).not.toHaveTextContent('ไม่บังคับ');
    await events.type(within(dialog).getByLabelText('ชื่อผู้ใช้'), 'root2');
    await events.type(within(dialog).getByLabelText('ชื่อ'), 'ใหม่');
    await events.click(within(dialog).getByRole('button', { name: /^เพิ่มผู้ใช้$/ }));
    expect(dialog.querySelector('#user-password-error')).toHaveTextContent('ตั้งรหัสผ่าน');
    expect(within(dialog).getByRole('button', { name: /^เพิ่มผู้ใช้$/ })).toBeEnabled();
    expect(api.post).not.toHaveBeenCalled();

    await events.type(document.getElementById('user-password')!, 'short');
    await events.click(within(dialog).getByRole('button', { name: /^เพิ่มผู้ใช้$/ }));
    expect(dialog.querySelector('#user-password-error')).toHaveTextContent('รหัสผ่านต้องยาวอย่างน้อย 10 ตัวอักษร');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('keeps the SUPER_ADMIN password optional when editing', async () => {
    renderPasswordForm('edit');
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('label[for="user-password"]')).toHaveTextContent('ไม่บังคับ');
  });

  it('a SUPER_ADMIN choosing role SUPER_ADMIN still sees the password field', async () => {
    const events = userEvent.setup();
    signIn(['users:manage'], { roleCode: 'SUPER_ADMIN' });
    vi.mocked(api.get).mockResolvedValue({ data: { data: [
      { id: '1', code: 'SUPER_ADMIN', name: 'ผู้ดูแลระบบ', isSystem: true },
      { id: '2', code: 'OPERATOR', name: 'เจ้าหน้าที่', isSystem: true },
    ], total: 2 } });
    renderWithProviders(<UserFormDialog onClose={vi.fn()} />);
    const role = document.getElementById('user-role')!;
    await waitFor(() => expect(within(role).getByRole('option', { name: 'ผู้ดูแลระบบ' })).toBeInTheDocument());
    expect(document.getElementById('user-password')).toBeNull();
    await events.selectOptions(role, 'SUPER_ADMIN');
    expect(document.getElementById('user-password')).not.toBeNull();
    await events.selectOptions(role, 'OPERATOR');
    expect(document.getElementById('user-password')).toBeNull();
  });
});

describe('web accounts get a setup code', () => {
  async function createOperator(events: ReturnType<typeof userEvent.setup>) {
    const dialog = screen.getByRole('dialog');
    await events.type(within(dialog).getByLabelText('ชื่อผู้ใช้'), 'op9');
    await events.type(within(dialog).getByLabelText('ชื่อ'), 'ใหม่');
    await waitFor(() => expect(within(dialog).getByRole('combobox')).toBeEnabled());
    await events.selectOptions(within(dialog).getByRole('combobox'), 'OPERATOR');
    await events.type(within(dialog).getByLabelText('รหัสพนักงาน'), 'EMP-9');
    expect(document.getElementById('user-password')).toBeNull();
    expect(within(dialog).queryByText(translate('th', 'users.form.setupCodeCreateHint'))).not.toBeInTheDocument();
    await events.click(within(dialog).getByRole('button', { name: /^เพิ่มผู้ใช้$/ }));
  }

  it('creating an OPERATOR sends no password and shows the one-time code instead of closing', async () => {
    const events = userEvent.setup();
    const onClose = vi.fn();
    vi.mocked(api.post).mockResolvedValue({ data: {
      ...account({ id: '8', username: 'op9' }), setupCode: 'ABCD-EFGH', setupCodeExpiresAt: '2026-12-19T03:00:00.000Z',
    } });
    renderWithProviders(<UserFormDialog onClose={onClose} />);
    await createOperator(events);

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/users', {
      username: 'op9', firstName: 'ใหม่', lastName: '', roleCode: 'OPERATOR', employeeCode: 'EMP-9',
    }));
    const codeDialog = await screen.findByRole('dialog', { name: translate('th', 'users.setup.dialogTitle') });
    expect(codeDialog).toHaveTextContent('ABCD-EFGH');
    expect(onClose).not.toHaveBeenCalled();
    await events.click(within(codeDialog).getByRole('button', { name: translate('th', 'users.setup.done') }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes as before when the response has no setup code', async () => {
    const events = userEvent.setup();
    const onClose = vi.fn();
    vi.mocked(api.post).mockResolvedValue({ data: { ...account({ id: '8', username: 'op9' }), setupCode: null } });
    renderWithProviders(<UserFormDialog onClose={onClose} />);
    await createOperator(events);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(translate('th', 'users.setup.dialogTitle'))).toBeNull();
  });
});

describe('Microsoft-managed profile fields', () => {
  it('hides setup-code guidance and the validation checklist when editing', () => {
    renderWithProviders(<UserFormDialog user={account({ azureLinked: true })} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByText(translate('th', 'users.form.setupCodeEditHint'))).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('list')).not.toBeInTheDocument();
    expect(document.getElementById('user-password')).toBeNull();
  });

  it('validates optional email beneath the field only after saving', async () => {
    const events = userEvent.setup();
    renderWithProviders(<UserFormDialog user={account({ email: null })} onClose={vi.fn()} />);
    const email = document.getElementById('user-email')!;
    const save = screen.getByRole('button', { name: 'บันทึก' });
    await events.type(email, 'invalid');
    expect(screen.queryByText('รูปแบบอีเมลไม่ถูกต้อง')).not.toBeInTheDocument();
    expect(email).not.toHaveAttribute('aria-invalid', 'true');
    expect(save).toBeEnabled();
    await events.click(save);
    expect(email).toHaveFocus();
    expect(email).toHaveAccessibleDescription('รูปแบบอีเมลไม่ถูกต้อง');
    expect(screen.getByText('รูปแบบอีเมลไม่ถูกต้อง')).toHaveAttribute('id', 'user-email-error');
    expect(api.patch).not.toHaveBeenCalled();
    await events.type(email, '@example.test');
    expect(screen.queryByText('รูปแบบอีเมลไม่ถูกต้อง')).not.toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).queryByRole('list')).not.toBeInTheDocument();
    expect(email).not.toHaveClass('enabled:border-success');
  });

  it.each([null, 'somchai@example.test'])('allows renaming an unlinked username with email %s', async (email) => {
    const events = userEvent.setup();
    renderWithProviders(<UserFormDialog user={account({ email })} onClose={vi.fn()} />);
    const username = document.getElementById('user-username')!;
    expect(username).toBeEnabled();
    await events.clear(username);
    await events.type(username, 'New.Name');
    await events.click(screen.getByRole('button', { name: /^บันทึก$/ }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/users/7', { username: 'new.name' }));
  });

  it('keeps a linked Microsoft username disabled', () => {
    renderWithProviders(<UserFormDialog user={account({ azureLinked: true })} onClose={vi.fn()} />);
    expect(document.getElementById('user-username')).toBeDisabled();
  });

  it('lets the username be typed when the Microsoft one cannot be used', async () => {
    const events = userEvent.setup();
    vi.mocked(api.post).mockResolvedValue({ data: account({ id: '8', azureLinked: true }) });
    renderWithProviders(<UserFormDialog prefill={{
      ...emptyUserForm(), firstName: 'สมชาย', email: 'ab@example.test', azureObjectId: 'oid-1', roleCode: 'VIEWER', employeeCode: 'EMP-1',
    }} onClose={vi.fn()} />);
    const username = document.getElementById('user-username')!;
    expect(username).toBeEnabled();
    expect(username).toHaveAccessibleDescription('ชื่อผู้ใช้จาก Microsoft ใช้ไม่ได้ ตั้งชื่อเองได้ที่นี่');
    await events.type(username, 'ab.staff');
    expect(username).toHaveValue('ab.staff');
    await events.click(screen.getByRole('button', { name: /^เพิ่มผู้ใช้$/ }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/users', expect.objectContaining({ username: 'ab.staff', azureObjectId: 'oid-1' })));
  });

  it('opens a Microsoft username for editing when another account already uses it', async () => {
    const events = userEvent.setup();
    vi.mocked(api.post)
      .mockRejectedValueOnce(new AxiosError('conflict', 'ERR', undefined, undefined, {
        status: 409, data: { code: 'USERNAME_TAKEN', message: 'ชื่อผู้ใช้นี้ถูกใช้แล้ว' },
      } as AxiosResponse))
      .mockResolvedValueOnce({ data: account({ id: '8', azureLinked: true }) });
    renderWithProviders(<UserFormDialog prefill={{
      ...emptyUserForm(), username: 'somchai', firstName: 'สมชาย', azureObjectId: 'oid-1', roleCode: 'VIEWER', employeeCode: 'EMP-1',
    }} onClose={vi.fn()} />);
    const username = document.getElementById('user-username')!;
    expect(username).toBeDisabled();
    await events.click(screen.getByRole('button', { name: /^เพิ่มผู้ใช้$/ }));
    await waitFor(() => expect(username).toHaveFocus());
    expect(username).toHaveAccessibleDescription('ชื่อผู้ใช้นี้ถูกใช้แล้ว');
    await events.type(username, '2');
    expect(username).toBeEnabled();
    await events.click(screen.getByRole('button', { name: /^เพิ่มผู้ใช้$/ }));
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith('/users', expect.objectContaining({ username: 'somchai2' })));
  });

  it('locks the role of the signed-in account and says why', async () => {
    signIn(['users:manage'], { id: '7', username: 'somchai', roleCode: 'OPERATOR' });
    renderWithProviders(<UserFormDialog user={account()} onClose={vi.fn()} />);
    const role = document.getElementById('user-role')!;
    await waitFor(() => expect(role).toHaveValue('OPERATOR'));
    expect(role).toBeDisabled();
    expect(role).toHaveAccessibleDescription('เปลี่ยนบทบาทของตัวเองไม่ได้');
  });

  it('says the roles failed to load and loads them again on retry', async () => {
    const events = userEvent.setup();
    signIn(['users:manage']);
    vi.mocked(api.get).mockReset()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue({ data: { data: [{ id: '2', code: 'OPERATOR', name: 'เจ้าหน้าที่', isSystem: true }], total: 1 } });
    renderWithProviders(<UserFormDialog onClose={vi.fn()} />);
    expect(await screen.findByText('โหลดตัวเลือกไม่สำเร็จ')).toBeInTheDocument();
    const role = document.getElementById('user-role')!;
    expect(role).toBeDisabled();
    await events.click(screen.getByRole('button', { name: 'ลองใหม่' }));
    expect(await within(role).findByRole('option', { name: 'เจ้าหน้าที่' })).toBeInTheDocument();
    expect(role).toBeEnabled();
    expect(screen.queryByText('โหลดตัวเลือกไม่สำเร็จ')).not.toBeInTheDocument();
  });

  it('updates the signed-in username after renaming the current account', async () => {
    const events = userEvent.setup();
    signIn(['users:manage'], { id: '7', username: 'somchai', roleCode: 'ADMIN' });
    vi.mocked(api.patch).mockResolvedValue({ data: account({ username: 'new.name', roleCode: 'ADMIN' }) });
    renderWithProviders(<UserFormDialog user={account({ roleCode: 'ADMIN' })} onClose={vi.fn()} />);
    await events.clear(document.getElementById('user-username')!);
    await events.type(document.getElementById('user-username')!, 'new.name');
    await events.click(screen.getByRole('button', { name: /^บันทึก$/ }));
    await waitFor(() => expect(useAuthStore.getState().user?.username).toBe('new.name'));
  });
  it('keeps the UPN-derived username disabled when creating from Entra and allows a phone', async () => {
    const events = userEvent.setup();
    vi.mocked(api.post).mockResolvedValue({ data: account({ id: '8', azureLinked: true, phone: '0812345678' }) });
    renderWithProviders(<UserFormDialog prefill={{
      ...emptyUserForm(), username: 'somchai', firstName: 'สมชาย', lastName: 'ใจดี',
      email: 'somchai@example.test', azureObjectId: 'oid-1', roleCode: 'VIEWER', employeeCode: 'EMP-1',
    }} onClose={vi.fn()} />);
    const username = document.getElementById('user-username')!;
    expect(username).toBeDisabled();
    const phone = screen.getByLabelText(/เบอร์โทร/);
    expect(phone).toBeEnabled();
    await events.type(phone, '0812345678');
    expect(document.getElementById('user-password')).toBeNull();
    await events.click(screen.getByRole('button', { name: /^เพิ่มผู้ใช้$/ }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/users', expect.objectContaining({
      username: 'somchai', phone: '0812345678',
    })));
    expect(vi.mocked(api.post).mock.calls[0]![1]).not.toHaveProperty('password');
  });
  it.each([
    ['a linked account with email', account({ azureLinked: true })],
    ['a linked account without email', account({ email: null, azureLinked: true })],
  ])('disables name, surname, and email for %s while allowing role changes', async (_label, user) => {
    const events = userEvent.setup();
    renderWithProviders(<UserFormDialog user={user} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    for (const id of ['user-firstname', 'user-lastname', 'user-email']) {
      expect(dialog.querySelector(`#${id}`)).toBeDisabled();
    }
    const role = within(dialog).getByRole('combobox');
    await waitFor(() => expect(role).toBeEnabled());
    await events.selectOptions(role, 'VIEWER');
    await events.click(within(dialog).getByRole('button', { name: /^บันทึก$/ }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/users/7', { roleCode: 'VIEWER' }));
  });

  it('keeps an unlinked account with email editable so a typo can be fixed', async () => {
    const events = userEvent.setup();
    renderWithProviders(<UserFormDialog user={account()} onClose={vi.fn()} />);
    const email = document.getElementById('user-email')!;
    expect(document.getElementById('user-firstname')).toBeEnabled();
    expect(document.getElementById('user-lastname')).toBeEnabled();
    expect(email).toBeEnabled();
    expect(screen.queryByText('มาจาก Entra แก้ได้ที่ Entra เท่านั้น')).not.toBeInTheDocument();
    await events.clear(email);
    await events.type(email, 'somchai.j@example.test');
    await events.click(screen.getByRole('button', { name: /^บันทึก$/ }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/users/7', { email: 'somchai.j@example.test' }));
  });

  it('keeps local profiles without email editable, including while entering their first email', async () => {
    const events = userEvent.setup();
    renderWithProviders(<UserFormDialog user={account({ email: null })} onClose={vi.fn()} />);
    const firstName = document.getElementById('user-firstname')!;
    const lastName = document.getElementById('user-lastname')!;
    const email = document.getElementById('user-email')!;
    expect(firstName).toBeEnabled();
    expect(lastName).toBeEnabled();
    expect(email).toBeEnabled();
    await events.clear(firstName);
    await events.type(firstName, 'สมหญิง');
    await events.type(email, 'somying@example.test');
    expect(email).toBeEnabled();
    expect(email).toHaveValue('somying@example.test');
    await events.click(screen.getByRole('button', { name: /^บันทึก$/ }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/users/7', {
      firstName: 'สมหญิง', email: 'somying@example.test',
    }));
  });
});

describe('booking employee ref field', () => {
  const rolesWithLeader = () =>
    vi.mocked(api.get).mockResolvedValue({ data: { data: [
      { id: '2', code: 'OPERATOR', name: 'เจ้าหน้าที่', isSystem: true },
      { id: '5', code: 'TEAM_LEADER', name: 'หัวหน้าทีม', isSystem: true },
    ], total: 2 } });

  it('shows employee ref for team leader only', async () => {
    signIn(['users:manage']);
    rolesWithLeader();
    const events = userEvent.setup();
    renderWithProviders(<UserFormDialog onClose={vi.fn()} />);
    expect(screen.queryByLabelText(/^รหัสอ้างอิง Booking/)).not.toBeInTheDocument();

    const role = document.getElementById('user-role')!;
    await waitFor(() => expect(within(role).getByRole('option', { name: 'หัวหน้าทีม' })).toBeInTheDocument());
    await events.selectOptions(role, 'TEAM_LEADER');
    expect(screen.getByLabelText(/^รหัสอ้างอิง Booking/)).toBeInTheDocument();

    await events.selectOptions(role, 'OPERATOR');
    expect(screen.queryByLabelText(/^รหัสอ้างอิง Booking/)).not.toBeInTheDocument();
  });

  it('keeps showing a ref an account already has and sends null when it is cleared', async () => {
    signIn(['users:manage']);
    rolesWithLeader();
    const events = userEvent.setup();
    vi.mocked(api.patch).mockResolvedValue({ data: account({ bookingEmployeeRef: null }) });
    renderWithProviders(<UserFormDialog user={account({ email: null, bookingEmployeeRef: 'EMP-1' })} onClose={vi.fn()} />);

    const field = screen.getByLabelText(/^รหัสอ้างอิง Booking/);
    expect(field).toHaveValue('EMP-1');
    await events.clear(field);
    await events.click(screen.getByRole('button', { name: 'บันทึก' }));

    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/users/7', { bookingEmployeeRef: null }));
  });

  const clearedHint = 'เมื่อบันทึก ระบบจะล้างรหัสอ้างอิง Booking และนำชื่อผู้ใช้นี้ออกจากใบงาน';
  const leader = (over: Partial<UserRow> = {}) =>
    account({ roleId: '5', roleCode: 'TEAM_LEADER', roleName: 'หัวหน้าทีม', phone: '0812345678', bookingEmployeeRef: 'EMP-1', ...over });
  const openRoleChange = async (user: UserRow) => {
    signIn(['users:manage']);
    rolesWithLeader();
    renderWithProviders(<UserFormDialog user={user} onClose={vi.fn()} />);
    const role = document.getElementById('user-role')!;
    await within(role).findByRole('option', { name: 'หัวหน้าทีม' });
    return { events: userEvent.setup(), role };
  };

  it('says the ref will be cleared when a team leader gets another role, and sends only the role', async () => {
    const { events, role } = await openRoleChange(leader());
    const field = screen.getByLabelText(/^รหัสอ้างอิง Booking/);
    expect(role).not.toHaveAccessibleDescription();
    await events.clear(field);
    await events.type(field, 'EMP-2');

    await events.selectOptions(role, 'OPERATOR');
    expect(role).toHaveAccessibleDescription(clearedHint);
    expect(screen.queryByLabelText(/^รหัสอ้างอิง Booking/)).not.toBeInTheDocument();
    await events.click(screen.getByRole('button', { name: 'บันทึก' }));

    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/users/7', { roleCode: 'OPERATOR' }));
  });

  it('brings the ref field back without the notice when the role is set back', async () => {
    const { events, role } = await openRoleChange(leader());
    await events.selectOptions(role, 'OPERATOR');
    await events.selectOptions(role, 'TEAM_LEADER');
    expect(screen.getByLabelText(/^รหัสอ้างอิง Booking/)).toHaveValue('EMP-1');
    expect(role).not.toHaveAccessibleDescription();
  });

  it.each([
    { name: 'the account has no ref', user: leader({ bookingEmployeeRef: null }), pick: 'OPERATOR' },
    { name: 'no role is chosen', user: leader(), pick: '' },
  ])('says nothing about clearing when $name', async ({ user, pick }) => {
    const { events, role } = await openRoleChange(user);
    await events.selectOptions(role, pick);
    expect(screen.queryByText(clearedHint)).not.toBeInTheDocument();
  });
});

it('does not send a ref typed for a team leader after switching to another role', async () => {
  signIn(['users:manage']);
  vi.mocked(api.get).mockResolvedValue({ data: { data: [
    { id: '2', code: 'OPERATOR', name: 'เจ้าหน้าที่', isSystem: true },
    { id: '5', code: 'TEAM_LEADER', name: 'หัวหน้าทีม', isSystem: true },
  ], total: 2 } });
  const events = userEvent.setup();
  renderWithProviders(<UserFormDialog prefill={{ ...emptyUserForm(), username: 'somchai', firstName: 'สมชาย', employeeCode: 'EMP-1' }} onClose={vi.fn()} />);
  const role = document.getElementById('user-role')!;
  await within(role).findByRole('option', { name: 'หัวหน้าทีม' });
  await events.selectOptions(role, 'TEAM_LEADER');
  await events.type(screen.getByLabelText(/^รหัสอ้างอิง Booking/), 'BK-1');
  await events.selectOptions(role, 'OPERATOR');
  await events.click(screen.getByRole('button', { name: /^เพิ่มผู้ใช้$/ }));
  await waitFor(() => expect(api.post).toHaveBeenCalledOnce());
  expect(vi.mocked(api.post).mock.calls[0]![1]).not.toHaveProperty('bookingEmployeeRef');
});

describe('save failures and focus', () => {
  it('shows a non-username server error in the form and sends the typed last name', async () => {
    const events = userEvent.setup();
    vi.mocked(api.post).mockRejectedValue(
      new AxiosError('failed', 'ERR_BAD_RESPONSE', undefined, undefined, {
        status: 500,
        data: { statusCode: 500, code: 'INTERNAL', message: 'ระบบขัดข้อง' },
      } as AxiosResponse),
    );
    renderWithProviders(<UserFormDialog onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    await events.type(within(dialog).getByLabelText('ชื่อผู้ใช้'), 'newuser');
    await events.type(within(dialog).getByLabelText('ชื่อ'), 'ใหม่');
    await events.type(document.getElementById('user-lastname')!, 'นามสกุล');
    await waitFor(() => expect(within(dialog).getByRole('combobox')).toBeEnabled());
    await events.selectOptions(within(dialog).getByRole('combobox'), 'VIEWER');
    await events.type(within(dialog).getByLabelText('รหัสพนักงาน'), 'EMP-1');
    await events.click(within(dialog).getByRole('button', { name: /^เพิ่มผู้ใช้$/ }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/users', expect.objectContaining({ lastName: 'นามสกุล' })),
    );
    const alert = await within(dialog).findByText('ระบบขัดข้อง', { selector: '[role="alert"] *' });
    expect(alert.closest('[role="alert"]')).toHaveTextContent('บันทึกผู้ใช้ไม่สำเร็จ');
    expect(dialog.querySelector('#user-username-error')).toBeNull();
  });

  it('leaves focus alone on close when nothing on the page held focus at open', async () => {
    const activeElement = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(null);
    const { rerender } = renderWithProviders(<UserFormDialog onClose={vi.fn()} />);
    activeElement.mockRestore();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    rerender(<></>);
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body).toHaveFocus();
  });

  it('stays open on Escape while the save is in flight', async () => {
    const events = userEvent.setup();
    const onClose = vi.fn();
    const pending = deferred<{ data: UserRow }>();
    vi.mocked(api.patch).mockReturnValue(pending.promise);
    renderWithProviders(<UserFormDialog user={account()} onClose={onClose} />);
    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('combobox')).toBeEnabled());
    await events.selectOptions(within(dialog).getByRole('combobox'), 'VIEWER');
    await events.click(within(dialog).getByRole('button', { name: /^บันทึก$/ }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));

    await events.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();

    pending.resolve({ data: account({ roleCode: 'VIEWER' }) });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('shows missing fields and focuses the first invalid field after saving', async () => {
    const events = userEvent.setup();
    renderWithProviders(<UserFormDialog onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    await events.type(within(dialog).getByLabelText('ชื่อผู้ใช้'), 'newuser');
    const save = within(dialog).getByRole('button', { name: /^เพิ่มผู้ใช้$/ });
    expect(save).toBeEnabled();
    expect(screen.queryByText(translate('th', 'users.form.errorRoleRequired'))).not.toBeInTheDocument();
    await events.click(save);
    expect(document.getElementById('user-role')).toHaveFocus();
    expect(screen.getByText(translate('th', 'users.form.errorRoleRequired'))).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    await events.type(within(dialog).getByLabelText('ชื่อ'), 'ใหม่');
    await waitFor(() => expect(within(dialog).getByRole('combobox')).toBeEnabled());
    await events.selectOptions(within(dialog).getByRole('combobox'), 'OPERATOR');
    await events.type(within(dialog).getByLabelText('รหัสพนักงาน'), 'EMP-1');
    expect(save).toBeEnabled();
  });
});

describe('team leader access fields', () => {
  const rolesWithLeader = () =>
    vi.mocked(api.get).mockResolvedValue({ data: { data: [
      { id: '2', code: 'OPERATOR', name: 'เจ้าหน้าที่', isSystem: true },
      { id: '5', code: 'TEAM_LEADER', name: 'หัวหน้าทีม', isSystem: true },
    ], total: 2 } });

  it('hides the password field for TEAM_LEADER and shows employee code', async () => {
    signIn(['users:manage']);
    rolesWithLeader();
    const events = userEvent.setup();
    renderWithProviders(<UserFormDialog onClose={vi.fn()} />);
    expect(screen.getByLabelText(/^รหัสพนักงาน/)).toBeInTheDocument();

    const role = document.getElementById('user-role')!;
    await waitFor(() => expect(within(role).getByRole('option', { name: 'หัวหน้าทีม' })).toBeInTheDocument());
    await events.selectOptions(role, 'TEAM_LEADER');
    expect(screen.queryByLabelText(/^รหัสผ่าน/)).not.toBeInTheDocument();
    expect(screen.getByText(translate('th', 'users.form.teamLeaderPasswordHint'))).toBeInTheDocument();

    await events.type(screen.getByLabelText('ชื่อผู้ใช้'), 'lead9');
    await events.type(screen.getByLabelText('ชื่อ'), 'หัวหน้า');
    await events.type(screen.getByLabelText('เบอร์โทร'), '0812345678');
    const employeeCode = screen.getByLabelText('รหัสพนักงาน');
    expect(employeeCode).toBeRequired();
    await events.click(screen.getByRole('button', { name: 'เพิ่มผู้ใช้' }));
    expect(employeeCode).toHaveFocus();
    expect(screen.getByText('กรุณากรอกรหัสพนักงาน')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    await events.type(employeeCode, 'EMP-0009');
    await events.click(screen.getByRole('button', { name: 'เพิ่มผู้ใช้' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/users', {
      username: 'lead9', firstName: 'หัวหน้า', lastName: '', roleCode: 'TEAM_LEADER', phone: '0812345678', employeeCode: 'EMP-0009',
    }));
  });

  it('asks a new team leader for a phone and explains what it is for', async () => {
    signIn(['users:manage']);
    rolesWithLeader();
    const events = userEvent.setup();
    renderWithProviders(<UserFormDialog onClose={vi.fn()} />);
    const role = document.getElementById('user-role')!;
    await waitFor(() => expect(within(role).getByRole('option', { name: 'หัวหน้าทีม' })).toBeInTheDocument());
    const hint = translate('th', 'users.form.phoneTeamLeaderHint');
    expect(screen.getByLabelText(/^เบอร์โทร\s*\(ไม่บังคับ\)$/)).not.toBeRequired();
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
    await events.selectOptions(role, 'TEAM_LEADER');
    const phone = screen.getByLabelText('เบอร์โทร');
    expect(phone).toBeRequired();
    expect(phone).toHaveAccessibleDescription(hint);

    await events.type(screen.getByLabelText('ชื่อผู้ใช้'), 'lead9');
    await events.type(screen.getByLabelText('ชื่อ'), 'หัวหน้า');
    await events.type(screen.getByLabelText('รหัสพนักงาน'), 'EMP-0009');
    await events.click(screen.getByRole('button', { name: 'เพิ่มผู้ใช้' }));
    expect(phone).toHaveFocus();
    expect(phone).toHaveAccessibleDescription(translate('th', 'users.form.errorPhoneRequired'));
    expect(api.post).not.toHaveBeenCalled();
  });

  it('lets a team leader without a phone be edited but refuses to remove one that exists', async () => {
    signIn(['users:manage']);
    rolesWithLeader();
    const events = userEvent.setup();
    const leader = account({ email: null, roleId: '5', roleCode: 'TEAM_LEADER', roleName: 'หัวหน้าทีม' });
    const { unmount } = renderWithProviders(<UserFormDialog user={leader} onClose={vi.fn()} />);
    await events.type(document.getElementById('user-firstname')!, 'ใหม่');
    await events.click(screen.getByRole('button', { name: 'บันทึก' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/users/7', { firstName: 'สมชายใหม่' }));
    unmount();

    vi.mocked(api.patch).mockClear();
    renderWithProviders(<UserFormDialog user={{ ...leader, phone: '0812345678' }} onClose={vi.fn()} />);
    await events.clear(screen.getByLabelText('เบอร์โทร'));
    await events.click(screen.getByRole('button', { name: 'บันทึก' }));
    expect(screen.getByText(translate('th', 'users.form.errorPhoneRequired'))).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('asks for a phone when an account becomes a team leader', async () => {
    signIn(['users:manage']);
    rolesWithLeader();
    const events = userEvent.setup();
    renderWithProviders(<UserFormDialog user={account()} onClose={vi.fn()} />);
    const role = document.getElementById('user-role')!;
    await waitFor(() => expect(within(role).getByRole('option', { name: 'หัวหน้าทีม' })).toBeInTheDocument());
    await events.selectOptions(role, 'TEAM_LEADER');
    await events.click(screen.getByRole('button', { name: 'บันทึก' }));
    expect(screen.getByText(translate('th', 'users.form.errorPhoneRequired'))).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
    await events.type(screen.getByLabelText('เบอร์โทร'), '0812345678');
    await events.click(screen.getByRole('button', { name: 'บันทึก' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/users/7', { roleCode: 'TEAM_LEADER', phone: '0812345678' }));
  });
});
