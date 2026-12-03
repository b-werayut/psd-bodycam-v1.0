import { describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { dashboardApi } from './dashboard.api';

vi.mock('@/lib/apiClient', () => ({
  api: { get: vi.fn() },
}));

describe('dashboardApi', () => {
  it('reads the overview body', async () => {
    const body = { generatedAt: '2026-12-02T10:00:00.000Z' };
    vi.mocked(api.get).mockResolvedValue({ data: body });

    await expect(dashboardApi.overview()).resolves.toBe(body);
    expect(api.get).toHaveBeenCalledWith('/dashboard/overview');
  });
});
