import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { GPS_EXPORT_MAX_DEVICES, gpsExportsApi } from './gpsExports.api';

vi.mock('@/lib/apiClient', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const get = vi.mocked(api.get);
const post = vi.mocked(api.post);
const queued = {
  id: '5', status: 1, progress: 0, fromDate: '2026-12-01', toDate: '2026-12-03',
  deviceCount: 2, rowCount: null, fileName: null, fileSizeBytes: null,
  requestedAt: '2026-12-03T14:00:00.000Z', expiresAt: null, errorMessage: null,
};

describe('gpsExportsApi', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
  });

  it('allows up to 30 cameras per file', () => {
    expect(GPS_EXPORT_MAX_DEVICES).toBe(30);
  });

  it('requests an export with the cameras and exact UTC bounds', async () => {
    const range = { startAt: '2026-12-01T03:00:00.000Z', endAt: '2026-12-03T09:30:00.000Z' };
    const body = { deviceIds: ['1', '2'], ...range };
    post.mockResolvedValueOnce({ data: { ...queued, ...range } });
    await expect(gpsExportsApi.request(body)).resolves.toEqual({ ...queued, ...range });
    expect(post).toHaveBeenLastCalledWith('/tracking/exports', body);
  });

  it('lists my exports', async () => {
    const page = { data: [queued], page: 1, pageSize: 20, total: 1 };
    get.mockResolvedValueOnce({ data: page });
    await expect(gpsExportsApi.list()).resolves.toEqual(page);
    expect(get).toHaveBeenLastCalledWith('/tracking/exports');
  });

  it('asks for a download ticket', async () => {
    const ticket = { url: '/api/tracking/exports/download?ticket=abc', fileName: 'gps-history_20261201-20261203.xlsx' };
    post.mockResolvedValueOnce({ data: ticket });
    await expect(gpsExportsApi.ticket('5')).resolves.toEqual(ticket);
    expect(post).toHaveBeenLastCalledWith('/tracking/exports/5/download-ticket');
  });

  it('rejects malformed exports and download tickets', async () => {
    get.mockResolvedValueOnce({ data: { data: [{ ...queued, status: 'queued' }], page: 1, pageSize: 20, total: 1 } });
    post.mockResolvedValueOnce({ data: { ...queued, deviceCount: null } });
    post.mockResolvedValueOnce({ data: { url: null, fileName: 'gps.xlsx' } });

    await expect(gpsExportsApi.list()).rejects.toThrow();
    await expect(gpsExportsApi.request({ deviceIds: ['1'], startAt: '2026-12-01T03:00:00.000Z', endAt: '2026-12-03T09:30:00.000Z' })).rejects.toThrow();
    await expect(gpsExportsApi.ticket('5')).rejects.toThrow();
  });
});
