import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TranslationKey } from '@/i18n/locales/th';
import { translate } from '@/i18n/translate';
import { api } from '@/lib/apiClient';
import { deferred } from '@/test/deferred';
import { BULK_MAX } from '../entraBulk';
import type { EntraDirectoryRow } from '../entraSync';
import { renderWithProviders, signIn, signOut } from '../testUtils';
import type { UserRow } from '../users.api';
import { EntraBulkCreateDialog } from './EntraBulkCreateDialog';

vi.mock('@/lib/apiClient', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const t = (key: TranslationKey, params?: Record<string, string | number>) =>
  translate('th', key, params);

const directoryRow = (upn: string, over: Partial<EntraDirectoryRow> = {}): EntraDirectoryRow => ({
  id: `oid-${upn}`,
  userPrincipalName: upn,
  displayName: null,
  mail: null,
  mobilePhone: null,
  accountEnabled: true,
  userType: 'Member',
  status: 'missing',
  keptLocalFields: [],
  linkTo: null,
  conflictReason: null,
  ...over,
});

beforeEach(() => {
  signIn(['users:manage'], { roleCode: 'ADMIN' });
  vi.mocked(api.post).mockReset();
  vi.mocked(api.get).mockReset().mockResolvedValue({
    data: {
      data: [{ id: '3', code: 'OPERATOR', name: 'เจ้าหน้าที่ปฏิบัติการ', isSystem: true }],
      total: 1,
      reservedPermissions: [],
    },
  });
});
afterEach(signOut);

describe('EntraBulkCreateDialog', () => {
  it('lists skipped rows with their reason and creates the rest without closing mid-run', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const created = deferred<{ data: UserRow }>();
    vi.mocked(api.post).mockReturnValue(created.promise);
    renderWithProviders(
      <EntraBulkCreateDialog
        rows={[
          directoryRow('somchai@psd.co.th'),
          directoryRow('somsri@psd.co.th', { status: 'linked', displayName: 'สมศรี' }),
          directoryRow('!!@psd.co.th'),
          directoryRow('somchai@other.co.th'),
        ]}
        onClose={onClose}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: t('users.entraSync.bulk.title') });
    const creatable = within(dialog).getByText('somchai', { selector: 'span' }).closest('li')!;
    expect(creatable).toHaveTextContent('somchai· somchai@psd.co.th');
    const skipped = within(dialog)
      .getByRole('heading', { name: t('users.entraSync.bulk.skippedTitle', { count: 3 }) })
      .closest('section')!;
    expect(within(skipped).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      `somsri@psd.co.th: ${t('users.entraSync.bulk.skip.notMissing')}`,
      `!!@psd.co.th: ${t('users.entraSync.bulk.skip.usernameEmpty')}`,
      `somchai@other.co.th: ${t('users.entraSync.bulk.skip.duplicateUsername')}`,
    ]);

    await waitFor(() =>
      expect(within(dialog).getByRole('option', { name: 'เจ้าหน้าที่ปฏิบัติการ' })).toBeInTheDocument(),
    );
    await user.selectOptions(within(dialog).getByLabelText(t('users.form.role')), 'OPERATOR');
    const confirm = within(dialog).getByRole('button', { name: t('users.entraSync.bulk.confirm', { count: 1 }) });
    expect(confirm).toBeDisabled();
    await user.type(within(creatable).getByLabelText(t('users.form.employeeCode')), 'EMP-1');
    expect(confirm).toBeEnabled();
    await user.click(
      within(dialog).getByRole('button', { name: t('users.entraSync.bulk.confirm', { count: 1 }) }),
    );
    expect(
      await within(dialog).findByRole('button', {
        name: t('users.entraSync.bulk.running', { done: 0, total: 1 }),
      }),
    ).toBeDisabled();
    expect(api.post).toHaveBeenCalledWith('/users', expect.objectContaining({ employeeCode: 'EMP-1' }));
    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();

    created.resolve({ data: {
      id: '25', username: 'somchai', firstName: 'somchai', lastName: '', email: 'somchai@psd.co.th',
      phone: null, roleId: '3', roleCode: 'OPERATOR', roleName: 'เจ้าหน้าที่ปฏิบัติการ',
      status: 1, lastLoginAt: null, azureLinked: true, ssoEnabled: true, bookingEmployeeRef: null, employeeCode: null, mobileAccess: null, passwordSetup: null, availableActions: ['edit'],
    } });
    const summary = await within(dialog).findByText(
      t('users.entraSync.bulk.doneSummary', { created: 1, failed: 0 }),
    );
    expect(summary.closest('[role="alert"]')).toHaveClass('bg-background');
    expect(summary.closest('[role="alert"]')).not.toHaveClass('text-destructive');
    expect(within(dialog).queryByText(t('users.entraSync.bulk.skippedTitle', { count: 3 }))).toBeNull();

    const closeButtons = within(dialog).getAllByRole('button', { name: t('common.close') });
    await user.click(closeButtons[closeButtons.length - 1]!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape while idle', async () => {
    const onClose = vi.fn();
    renderWithProviders(
      <EntraBulkCreateDialog rows={[directoryRow('somchai@psd.co.th')]} onClose={onClose} />,
    );
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('refuses more rows than one batch allows', () => {
    renderWithProviders(
      <EntraBulkCreateDialog
        rows={Array.from({ length: BULK_MAX + 1 }, (_, index) =>
          directoryRow(`user${String(index).padStart(2, '0')}@psd.co.th`),
        )}
        onClose={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: t('users.entraSync.bulk.title') });
    expect(
      within(dialog).getByText(t('users.entraSync.bulk.tooMany', { max: BULK_MAX })),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', {
        name: t('users.entraSync.bulk.confirm', { count: BULK_MAX + 1 }),
      }),
    ).toBeDisabled();
  });
});
