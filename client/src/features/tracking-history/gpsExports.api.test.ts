import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { GPS_EXPORT_MAX_DEVICES, gpsExportsApi } from './gpsExports.api';

vi.mock('@/lib/apiClient', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const get = vi.mocked(api.get);
const post = vi.mocked(api.post);

describe('gpsExportsApi', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
  });

  it('allows up to 30 cameras per file', () => {
    expect(GPS_EXPORT_MAX_DEVICES).toBe(30);
  });

  it('requests an export with the cameras and Bangkok days', async () => {
    const body = { deviceIds: ['1', '2'], fromDate: '2026-12-01', toDate: '2026-12-03' };
    post.mockResolvedValueOnce({ data: { id: '5', status: 1 } });
    await expect(gpsExportsApi.request(body)).resolves.toEqual({ id: '5', status: 1 });
    expect(post).toHaveBeenLastCalledWith('/tracking/exports', body);
  });

  it('lists my exports', async () => {
    const page = { data: [{ id: '5' }], page: 1, pageSize: 20, total: 1 };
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
});
