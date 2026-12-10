import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { deviceIdSchema } from '@/lib/deviceIdentity';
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

const from = '2026-11-22T17:00:00.000Z';
const to = '2026-11-23T17:00:00.000Z';
const emptyRoute = {
  device: { id: '7', code: 'CAM-7', name: null },
  from, to, rules: { stopRadiusM: 30, stopMinMinutes: 3, gapSeconds: 150 },
  pointCount: 0, suspectCount: 0, staleStartCount: 0, spikeCount: 0, smoothedCount: 0,
  truncated: false, start: null, end: null, totalDistanceM: 0, totalDistanceApprox: false,
  segments: [], gaps: [], timeline: [],
};

describe('historyApi.history', () => {
  beforeEach(() => vi.mocked(api.get).mockReset());

  it('asks for the route of one camera by database ID in the chosen range', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ data: emptyRoute });
    await expect(historyApi.history(deviceIdSchema.parse('7'), from, to)).resolves.toEqual(emptyRoute);
    expect(api.get).toHaveBeenCalledWith('/tracking/devices/7/history', { params: { from, to } });
  });

  it('rejects an unrecognized timeline variant in the API response', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ data: { ...emptyRoute, timeline: [{ kind: 'other' }] } });

    await expect(historyApi.history(deviceIdSchema.parse('7'), from, to)).rejects.toThrow();
  });
});

describe('historyApi.lastFixAt', () => {
  beforeEach(() => vi.mocked(api.get).mockReset());

  it('asks for the newest valid fix of one camera in the range', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ data: { lastFixAt: '2026-11-23T10:00:00.000Z' } });

    await expect(historyApi.lastFixAt(deviceIdSchema.parse('7'), from, to)).resolves.toBe('2026-11-23T10:00:00.000Z');
    expect(api.get).toHaveBeenCalledWith('/tracking/devices/7/last-fix', { params: { from, to } });
  });

  it('returns null when the camera has no fix in the range', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ data: { lastFixAt: null } });

    await expect(historyApi.lastFixAt(deviceIdSchema.parse('7'), from, to)).resolves.toBeNull();
  });

  it('rejects a response without lastFixAt', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ data: {} });

    await expect(historyApi.lastFixAt(deviceIdSchema.parse('7'), from, to)).rejects.toThrow();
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
