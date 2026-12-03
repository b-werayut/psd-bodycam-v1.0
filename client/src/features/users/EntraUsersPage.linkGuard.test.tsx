import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { EntraUsersPage } from './EntraUsersPage';
import type { EntraDirectoryRow } from './entraSync';
import { renderWithProviders, signIn, signOut } from './testUtils';
import type { EntraSyncResult } from './users.api';

vi.mock('@/lib/apiClient', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

vi.mock('./components/EntraDirectoryTable', () => ({
  EntraDirectoryTable: ({
    rows,
    onLink,
  }: {
    rows: EntraDirectoryRow[];
    onLink: (row: EntraDirectoryRow) => void;
  }) => (
    <button type="button" onClick={() => onLink(rows[0]!)}>
      link {rows[0]!.userPrincipalName}
    </button>
  ),
}));

const result: EntraSyncResult = {
  dryRun: true,
  entraTotal: 1,
  entraFetched: 1,
  entraDroppedByDomain: 0,
  filteredAtGraph: true,
  allowedDomains: [],
  domainFilteredAtGraph: false,
  domainField: 'userPrincipalName',
  applied: 0,
  unchanged: 1,
  updates: [],
  missingInSystem: [],
  notInEntra: [],
  conflicts: [],
  entraFields: [],
  entraUsers: [
    {
      id: 'oid-somsri',
      userPrincipalName: 'somsri@psd.co.th',
      displayName: 'สมศรี',
      mail: null,
      mobilePhone: null,
      accountEnabled: true,
      userType: 'Member',
    },
  ],
};

afterEach(signOut);

it('sends no link request for a row without a local account to link', async () => {
  signIn(['users:read', 'users:manage'], { roleCode: 'ADMIN' });
  vi.mocked(api.get).mockResolvedValue({ data: result });
  renderWithProviders(<EntraUsersPage />);

  await userEvent.click(await screen.findByRole('button', { name: 'link somsri@psd.co.th' }));
  expect(api.patch).not.toHaveBeenCalled();
});
