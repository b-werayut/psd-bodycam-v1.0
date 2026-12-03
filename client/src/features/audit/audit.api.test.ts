import { afterEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { auditApi } from './audit.api';

vi.mock('@/lib/apiClient', () => ({
  api: { get: vi.fn() },
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe('auditApi.list', () => {
  it('sends every filter that has a value', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: [], page: 1, pageSize: 50, total: 0 } });

    await auditApi.list({
      page: 1,
      pageSize: 50,
      search: 'somchai',
      userId: '5',
      action: 'CREATE_USER',
      resourceType: 'users',
      result: 2,
      from: '2026-09-30T17:00:00.000Z',
      to: '2026-10-01T16:59:59.999Z',
    });

    expect(api.get).toHaveBeenCalledWith('/audit-logs', {
      params: {
        page: 1,
        pageSize: 50,
        search: 'somchai',
        userId: '5',
        action: 'CREATE_USER',
        resourceType: 'users',
        result: 2,
        from: '2026-09-30T17:00:00.000Z',
        to: '2026-10-01T16:59:59.999Z',
      },
    });
  });
});
