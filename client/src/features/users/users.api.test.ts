import { describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { rolesApi, usersApi } from './users.api';

vi.mock('@/lib/apiClient', () => ({
  api: { delete: vi.fn(), get: vi.fn(), patch: vi.fn(), post: vi.fn(), put: vi.fn() },
}));

describe('usersApi response contracts', () => {
  it('rejects malformed user rows', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: [null], page: 1, pageSize: 10, total: 1 } });

    await expect(usersApi.list({ page: 1, pageSize: 10 })).rejects.toThrow();
  });

  it('rejects an incomplete directory result', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { dryRun: true, entraUsers: [] } });

    await expect(usersApi.entraDirectory()).rejects.toThrow();
  });

  it('preserves the directory when the server adds a conflict reason', async () => {
    const directory = {
      dryRun: true, entraTotal: 0, entraFetched: 0, entraDroppedByDomain: 0, filteredAtGraph: false,
      allowedDomains: [], domainFilteredAtGraph: false, domainField: 'userPrincipalName',
      applied: 0, unchanged: 0, updates: [], missingInSystem: [], notInEntra: [],
      conflicts: [{ upn: 'user@example.test', username: 'user', reason: 'newReason', detail: 'Conflict' }],
      entraUsers: [], entraFields: [],
    };
    vi.mocked(api.get).mockResolvedValue({ data: directory });

    await expect(usersApi.entraDirectory()).resolves.toEqual({
      ...directory,
      conflicts: [{ upn: 'user@example.test', username: 'user', reason: 'unknown', detail: 'Conflict' }],
    });
  });
});

describe('rolesApi response contracts', () => {
  it('rejects an invalid role in the catalog', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: [{ id: '1', code: 'ADMIN', name: 'Admin', isSystem: 1 }], total: 1 } });

    await expect(rolesApi.list()).rejects.toThrow();
  });

  it('defaults reserved permissions when an earlier backend omits them', async () => {
    const role = { id: '1', code: 'ADMIN', name: 'Admin', isSystem: true };
    vi.mocked(api.get).mockResolvedValue({ data: { data: [role], total: 1 } });

    await expect(rolesApi.list()).resolves.toEqual({ roles: [role], reservedPermissions: [] });
  });
});
