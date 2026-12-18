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

describe('password setup contracts', () => {
  const user = {
    id: '7', username: 'op9', firstName: 'x', lastName: '', email: null, phone: null,
    roleId: '2', roleCode: 'OPERATOR', roleName: 'เจ้าหน้าที่', status: 1, lastLoginAt: null,
    azureLinked: false, bookingEmployeeRef: null, availableActions: ['edit', 'issue-setup-code'],
  };

  it('reads passwordSetup and defaults it to null', async () => {
    const page = (rows: object[]) => ({ data: { data: rows, page: 1, pageSize: 50, total: rows.length } });
    vi.mocked(api.get).mockResolvedValueOnce(page([{ ...user, passwordSetup: { state: 'pending', expiresAt: '2026-12-19T03:00:00.000Z' } }, user]));
    const { data } = await usersApi.list({ page: 1, pageSize: 50 });
    expect(data.map((row) => row.passwordSetup)).toEqual([{ state: 'pending', expiresAt: '2026-12-19T03:00:00.000Z', requestedAt: null }, null]);
  });

  it('create returns the one-time setup code', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: { ...user, setupCode: 'ABCD-EFGH', setupCodeExpiresAt: '2026-12-19T03:00:00.000Z' } });
    const created = await usersApi.create({ username: 'op9', firstName: 'x', lastName: '', roleCode: 'OPERATOR', employeeCode: 'EMP-9' });
    expect([created.setupCode, created.setupCodeExpiresAt]).toEqual(['ABCD-EFGH', '2026-12-19T03:00:00.000Z']);
    vi.mocked(api.post).mockResolvedValueOnce({ data: user });
    expect((await usersApi.create({ username: 'op9', firstName: 'x', lastName: '', roleCode: 'OPERATOR', employeeCode: 'EMP-9' })).setupCode).toBeNull();
  });

  it('issueSetupCode posts to the user and parses the code', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: { setupCode: 'WXYZ-2345', setupCodeExpiresAt: '2026-12-19T03:00:00.000Z' } });
    await expect(usersApi.issueSetupCode('1')).resolves.toEqual({ setupCode: 'WXYZ-2345', setupCodeExpiresAt: '2026-12-19T03:00:00.000Z' });
    expect(api.post).toHaveBeenLastCalledWith('/users/1/setup-code');
    vi.mocked(api.post).mockResolvedValueOnce({ data: { setupCode: null } });
    await expect(usersApi.issueSetupCode('1')).rejects.toThrow();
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

  it('lists and dismisses setup code requests', async () => {
    const request = { userId: '7', username: 'op9', displayName: 'Op Nine', roleName: 'ผู้ปฏิบัติงาน', requestedAt: '2026-12-17T03:00:00.000Z' };
    vi.mocked(api.get).mockResolvedValueOnce({ data: [request] });
    await expect(usersApi.setupCodeRequests()).resolves.toEqual([request]);
    expect(api.get).toHaveBeenCalledWith('/users/setup-code-requests');

    vi.mocked(api.post).mockResolvedValueOnce({ data: '' });
    await expect(usersApi.dismissSetupCodeRequest('7')).resolves.toBeUndefined();
    expect(api.post).toHaveBeenCalledWith('/users/setup-code-requests/7/dismiss');
  });
});
