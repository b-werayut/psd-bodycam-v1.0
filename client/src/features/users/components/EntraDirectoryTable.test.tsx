import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { TranslationKey } from '@/i18n/locales/th';
import { translate } from '@/i18n/translate';
import { formatDateTime } from '@/lib/time';
import { directoryColumns, type EntraDirectoryRow } from '../entraSync';
import { renderWithProviders } from '../testUtils';
import { EntraDirectoryTable } from './EntraDirectoryTable';

const t = (key: TranslationKey, params?: Record<string, string | number>) =>
  translate('th', key, params);

const directoryRow = (over: Partial<EntraDirectoryRow> = {}): EntraDirectoryRow => ({
  id: 'oid-somsri-0000',
  userPrincipalName: 'somsri@psd.co.th',
  displayName: 'สมศรี',
  mail: null,
  mobilePhone: null,
  accountEnabled: false,
  userType: 'Member',
  createdDateTime: '2026-11-04T17:30:00.000Z',
  status: 'keptLocal',
  keptLocalFields: ['Email', 'Nickname'],
  linkTo: null,
  conflictReason: null,
  ...over,
});

function renderTable(rows: EntraDirectoryRow[], selected: ReadonlySet<string> = new Set()) {
  const handlers = {
    onToggle: vi.fn(),
    onTogglePage: vi.fn(),
    onCreate: vi.fn(),
    onLink: vi.fn(),
  };
  renderWithProviders(
    <EntraDirectoryTable
      rows={rows}
      columns={directoryColumns(true)}
      wide
      selected={selected}
      linkPendingUserId={null}
      {...handlers}
    />,
  );
  return handlers;
}

describe('EntraDirectoryTable', () => {
  it('shows disabled accounts, creation time and the fields kept local by name', () => {
    renderTable([directoryRow()]);

    const row = screen.getByRole('row', { name: /somsri@psd\.co\.th/ });
    expect(within(row).getByText(t('users.entraSync.enabled.no'))).toBeInTheDocument();
    expect(
      within(row).getByText(formatDateTime('2026-11-04T17:30:00.000Z', 'th')),
    ).toBeInTheDocument();
    expect(within(row).getByTitle('oid-somsri-0000')).toHaveTextContent('oid-soms…');
    expect(
      within(row).getByText(
        t('users.entraSync.rowStatusWithFields', {
          status: t('users.entraSync.rowStatus.keptLocal'),
          fields: `${t('users.entraSync.patchField.Email')}, Nickname`,
        }),
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: t('users.entraSync.bulk.selectPage') })).toBeDisabled();
  });

  it('selects remaining eligible rows from a partially selected page', async () => {
    const first = directoryRow({ id: 'first', status: 'missing' });
    const second = directoryRow({ id: 'second', status: 'missing', userPrincipalName: 'two@test.com' });
    const handlers = renderTable([first, second, directoryRow()], new Set([first.id]));
    const pageBox = screen.getByRole('checkbox', { name: t('users.entraSync.bulk.selectPage') });
    expect(pageBox).toBePartiallyChecked();
    await userEvent.click(pageBox);
    expect(handlers.onTogglePage).toHaveBeenCalledWith([first, second], true);
  });

  it('toggles one missing row and the whole page', async () => {
    const missing = directoryRow({
      id: 'oid-somchai',
      userPrincipalName: 'somchai@psd.co.th',
      status: 'missing',
      keptLocalFields: [],
    });
    const handlers = renderTable([missing, directoryRow()], new Set([missing.id]));

    const pageBox = screen.getByRole('checkbox', { name: t('users.entraSync.bulk.selectPage') });
    expect(pageBox).toBeChecked();
    await userEvent.click(
      screen.getByRole('checkbox', {
        name: t('users.entraSync.bulk.selectRow', { upn: 'somchai@psd.co.th' }),
      }),
    );
    expect(handlers.onToggle).toHaveBeenCalledWith(missing);
    await userEvent.click(pageBox);
    expect(handlers.onTogglePage).toHaveBeenCalledWith([missing], false);
  });
});
