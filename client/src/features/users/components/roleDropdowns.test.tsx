import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/apiClient';
import { renderWithProviders, signIn, signOut } from '../testUtils';
import { UserFormDialog } from './UserFormDialog';
import { EntraBulkCreateDialog } from './EntraBulkCreateDialog';

vi.mock('@/lib/apiClient', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

beforeEach(() => {
  vi.mocked(api.get).mockResolvedValue({ data: { data: [
    { id: '1', code: 'SUPER_ADMIN', name: 'ผู้ดูแลระบบสูงสุด', isSystem: true },
    { id: '2', code: 'ADMIN', name: 'ผู้ดูแลระบบ', isSystem: true },
    { id: '3', code: 'OPERATOR', name: 'ผู้ปฏิบัติการ', isSystem: true },
    { id: '4', code: 'VIEWER', name: 'ผู้ดูข้อมูล', isSystem: true },
    { id: '5', code: 'TEAM_LEADER', name: 'หัวหน้าทีม', isSystem: true },
    { id: '6', code: 'CUSTOM', name: 'Custom role', isSystem: false },
  ], total: 6 } });
});
afterEach(signOut);

it.each([
  ['ADMIN', 'single', false], ['ADMIN', 'bulk', false],
  ['SUPER_ADMIN', 'single', true], ['SUPER_ADMIN', 'bulk', true],
] as const)('%s gets only assignable roles in the %s dropdown', async (roleCode, form, allowSuperAdmin) => {
  signIn(['users:manage'], { roleCode });
  renderWithProviders(form === 'single'
    ? <UserFormDialog onClose={vi.fn()} />
    : <EntraBulkCreateDialog rows={[]} onClose={vi.fn()} />);
  const select = screen.getByRole('combobox');
  await waitFor(() => expect(within(select).getByRole('option', { name: 'ผู้ปฏิบัติการ' })).toBeInTheDocument());
  const codes = within(select).getAllByRole('option').map((option) => (option as HTMLOptionElement).value);
  expect(codes.includes('SUPER_ADMIN')).toBe(allowSuperAdmin);
  expect(codes).toContain('ADMIN');
});

it.each(['single', 'bulk'])('updates role labels with the language in the %s dropdown', async (form) => {
  window.localStorage.setItem('bodycam.language', 'en');
  signIn(['users:manage'], { roleCode: 'SUPER_ADMIN' });
  renderWithProviders(form === 'single'
    ? <UserFormDialog onClose={vi.fn()} />
    : <EntraBulkCreateDialog rows={[]} onClose={vi.fn()} />);
  const select = screen.getByRole('combobox');
  await waitFor(() => expect(select).toBeEnabled());

  expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual([
    'Select', 'Super admin', 'Admin', 'Operator', 'Viewer', 'Team leader', 'Custom role',
  ]);
  fireEvent.change(select, { target: { value: 'OPERATOR' } });
  expect(select).toHaveValue('OPERATOR');

  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'bodycam.language', newValue: 'th' }));
  });
  expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual([
    'เลือก', 'ผู้ดูแลระบบสูงสุด', 'ผู้ดูแลระบบ', 'ผู้ปฏิบัติการ', 'ผู้ดูข้อมูล', 'หัวหน้าทีม', 'Custom role',
  ]);
  expect(select).toHaveValue('OPERATOR');
});
