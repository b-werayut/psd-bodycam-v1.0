import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { historyApi } from './history.api';

vi.mock('@/lib/apiClient', () => ({ api: { get: vi.fn() } }));

const page = (from: number, count: number, total: number) => ({
  data: {
    data: Array.from({ length: count }, (_, i) => ({ id: String(from + i), deviceCode: `C-${from + i}`, name: null })),
    page: 1,
    pageSize: 100,
    total,
  },
});

describe('historyApi.history', () => {
  beforeEach(() => vi.mocked(api.get).mockReset());

  it('asks for the route of one camera in the chosen range, escaping the id', async () => {
    const body = { pointCount: 0 };
    vi.mocked(api.get).mockResolvedValueOnce({ data: body });
    await expect(historyApi.history('a/b', '2026-11-22T17:00:00.000Z', '2026-11-23T17:00:00.000Z')).resolves.toBe(body);
    expect(api.get).toHaveBeenCalledWith('/tracking/devices/a%2Fb/history', {
      params: { from: '2026-11-22T17:00:00.000Z', to: '2026-11-23T17:00:00.000Z' },
    });
  });
});

describe('historyApi.devices (review #8)', () => {
  beforeEach(() => vi.mocked(api.get).mockReset());

  it('loads every page of cameras, not only the first 100', async () => {
    vi.mocked(api.get)
      .mockResolvedValueOnce(page(1, 100, 230))
      .mockResolvedValueOnce(page(101, 100, 230))
      .mockResolvedValueOnce(page(201, 30, 230));
    const devices = await historyApi.devices();
    expect(devices).toHaveLength(230);
    expect(devices[229]).toEqual({ id: '230', deviceCode: 'C-230', name: null });
    expect(vi.mocked(api.get).mock.calls.map((c) => (c[1] as { params: { page: number } }).params.page)).toEqual([1, 2, 3]);
  });

  it('stops on an empty page even if total says more', async () => {
    vi.mocked(api.get).mockResolvedValueOnce(page(1, 100, 500)).mockResolvedValueOnce(page(101, 0, 500));
    expect(await historyApi.devices()).toHaveLength(100);
  });
});
