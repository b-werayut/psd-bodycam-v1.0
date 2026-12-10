import { afterEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { devicesApi } from './devices.api';

vi.mock('@/lib/apiClient', () => ({
  api: { get: vi.fn(), post: vi.fn() },
}));

afterEach(() => {
  vi.clearAllMocks();
});

const row = (id: string) => ({
  id,
  deviceCode: `BC-${id}`,
  name: null,
  vendorDeviceId: `BC-${id}`,
  model: 'MPT230',
  serialNo: null,
  kind: 1,
  status: 1,
  streamingEnabled: true,
  platformState: 'online',
  platformStatusFetchedAt: '2026-12-10T05:00:00.000Z',
  vendorSeenAt: '2026-12-10T05:00:00.000Z',
  vendorMissingSince: null,
  lastFixAt: null,
  lastLat: null,
  lastLng: null,
  currentTeam: null,
});

describe('devicesApi.all', () => {
  it('reads every page of 100 until it has the total', async () => {
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: { data: [row('1'), row('2')], page: 1, pageSize: 100, total: 3 } })
      .mockResolvedValueOnce({ data: { data: [row('3')], page: 2, pageSize: 100, total: 3 } });

    const rows = await devicesApi.all();

    expect(rows.map((item) => item.id)).toEqual(['1', '2', '3']);
    expect(api.get).toHaveBeenNthCalledWith(1, '/devices', { params: { page: 1, pageSize: 100 } });
    expect(api.get).toHaveBeenNthCalledWith(2, '/devices', { params: { page: 2, pageSize: 100 } });
  });

  it('rejects a row without a display state', async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: { data: [{ ...row('1'), platformState: 'sleeping' }], page: 1, pageSize: 100, total: 1 },
    });

    await expect(devicesApi.all()).rejects.toThrow();
  });
});

describe('devicesApi.sync', () => {
  it('posts to /devices/sync and returns the result', async () => {
    const result = {
      vendorTotal: 3, complete: true, created: 1, updated: 0, missing: 1, reappeared: 0, skipped: 1,
      createdCodes: ['BC-9'], missingCodes: ['BC-2'], reappearedCodes: [],
      skippedItems: [{ vendorDeviceId: 'NVR-1', reason: 'unsupportedType' }],
    };
    vi.mocked(api.post).mockResolvedValue({ data: result });

    await expect(devicesApi.sync()).resolves.toEqual(result);
    expect(api.post).toHaveBeenCalledWith('/devices/sync');
  });

  it('keeps an unknown skip reason instead of failing', async () => {
    vi.mocked(api.post).mockResolvedValue({
      data: {
        vendorTotal: 1, complete: true, created: 0, updated: 0, missing: 0, reappeared: 0, skipped: 1,
        createdCodes: [], missingCodes: [], reappearedCodes: [],
        skippedItems: [{ vendorDeviceId: 'X', reason: 'somethingNew' }],
      },
    });

    await expect(devicesApi.sync()).resolves.toMatchObject({ skippedItems: [{ vendorDeviceId: 'X', reason: 'somethingNew' }] });
  });
});
