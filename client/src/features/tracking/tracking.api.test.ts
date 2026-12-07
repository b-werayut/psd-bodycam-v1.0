import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { trackingApi, type PositionsResponse } from './tracking.api';

vi.mock('@/lib/apiClient', () => ({ api: { get: vi.fn() } }));

describe('trackingApi.positions', () => {
  beforeEach(() => vi.mocked(api.get).mockReset());

  it('reads the live snapshot of every camera', async () => {
    const body: PositionsResponse = { data: [], total: 0, fixActiveSeconds: 150 };
    vi.mocked(api.get).mockResolvedValueOnce({ data: body });
    await expect(trackingApi.positions()).resolves.toEqual(body);
    expect(api.get).toHaveBeenCalledWith('/tracking/positions');
  });

  it('rejects a malformed snapshot before it can reach the map', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ data: { data: [null], total: 1, fixActiveSeconds: 150 } });

    await expect(trackingApi.positions()).rejects.toThrow();
  });
});
