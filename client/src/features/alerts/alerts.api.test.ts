import { afterEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { alertsApi } from './alerts.api';

vi.mock('@/lib/apiClient', () => ({
  api: { get: vi.fn(), post: vi.fn() },
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe('alertsApi', () => {
  it('lists alerts with only the status and paging params', async () => {
    const body = { data: [], page: 2, pageSize: 20, total: 0 };
    vi.mocked(api.get).mockResolvedValue({ data: body });

    await expect(alertsApi.list({ status: 2, page: 2, pageSize: 20 })).resolves.toBe(body);
    expect(api.get).toHaveBeenCalledWith('/alerts', { params: { status: 2, page: 2, pageSize: 20 } });
  });

  it('reads the counts', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { new: 3, acknowledged: 1 } });

    await expect(alertsApi.counts()).resolves.toEqual({ new: 3, acknowledged: 1 });
    expect(api.get).toHaveBeenCalledWith('/alerts/counts');
  });

  it('acknowledges and resolves by id', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: { id: '7', status: 2 } });
    vi.mocked(api.post).mockResolvedValueOnce({ data: { id: '7', status: 3 } });

    await expect(alertsApi.acknowledge('7')).resolves.toEqual({ id: '7', status: 2 });
    await expect(alertsApi.resolve('7')).resolves.toEqual({ id: '7', status: 3 });
    expect(vi.mocked(api.post).mock.calls).toEqual([['/alerts/7/ack'], ['/alerts/7/resolve']]);
  });
});
