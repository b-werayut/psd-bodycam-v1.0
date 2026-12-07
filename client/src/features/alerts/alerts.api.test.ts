import { afterEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { alertsApi, type AlertRow } from './alerts.api';

vi.mock('@/lib/apiClient', () => ({
  api: { get: vi.fn(), post: vi.fn() },
}));

afterEach(() => {
  vi.clearAllMocks();
});

const alert: AlertRow = {
  id: '7', alertType: 1, severity: 2, status: 1, title: 'Camera offline', message: '',
  device: { id: '41', name: null, code: 'CAM-41' }, occurredAt: '2026-12-02T10:00:00.000Z',
  acknowledgedAt: null, acknowledgedBy: null, resolvedAt: null, resolvedBy: null,
  resolvedBySystem: false, availableActions: ['acknowledge', 'resolve'],
};

describe('alertsApi', () => {
  it('rejects a malformed row inside a page', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: [null], page: 1, pageSize: 20, total: 1 } });

    await expect(alertsApi.list({ status: 1, page: 1, pageSize: 20 })).rejects.toThrow();
  });

  it('rejects counts that are not numbers', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { new: '3', acknowledged: 1 } });

    await expect(alertsApi.counts()).rejects.toThrow();
  });

  it('lists alerts with only the status and paging params', async () => {
    const body = { data: [], page: 2, pageSize: 20, total: 0 };
    vi.mocked(api.get).mockResolvedValue({ data: body });

    await expect(alertsApi.list({ status: 2, page: 2, pageSize: 20 })).resolves.toEqual(body);
    expect(api.get).toHaveBeenCalledWith('/alerts', { params: { status: 2, page: 2, pageSize: 20 } });
  });

  it('reads the counts', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { new: 3, acknowledged: 1 } });

    await expect(alertsApi.counts()).resolves.toEqual({ new: 3, acknowledged: 1 });
    expect(api.get).toHaveBeenCalledWith('/alerts/counts');
  });

  it('acknowledges and resolves by id', async () => {
    const acknowledged = { ...alert, status: 2, availableActions: ['resolve'] };
    const resolved = { ...alert, status: 3, availableActions: [] };
    vi.mocked(api.post).mockResolvedValueOnce({ data: acknowledged });
    vi.mocked(api.post).mockResolvedValueOnce({ data: resolved });

    await expect(alertsApi.acknowledge('7')).resolves.toEqual(acknowledged);
    await expect(alertsApi.resolve('7')).resolves.toEqual(resolved);
    expect(vi.mocked(api.post).mock.calls).toEqual([['/alerts/7/ack'], ['/alerts/7/resolve']]);
  });
});
