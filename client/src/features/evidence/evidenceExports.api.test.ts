import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { evidenceExportsApi } from './evidenceExports.api';

vi.mock('@/lib/apiClient', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const get = vi.mocked(api.get);
const post = vi.mocked(api.post);
const range = { deviceCode: 'SIM-0001', startAt: '2026-11-25T01:00:00.000Z', endAt: '2026-11-25T01:10:00.000Z' };
const viewWithoutLength = {
  id: '5', status: 1, progress: 0, fileName: null, fileSizeBytes: null,
  startAt: range.startAt, endAt: range.endAt, expiresAt: null, errorMessage: null,
};
const view = { ...viewWithoutLength, mediaSeconds: 480, incomplete: true };

describe('evidenceExportsApi', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
  });

  it('reads the policy and one export', async () => {
    get.mockResolvedValueOnce({ data: { maxMinutes: 120 } });
    await expect(evidenceExportsApi.policy()).resolves.toEqual({ maxMinutes: 120 });
    expect(get).toHaveBeenLastCalledWith('/evidence-exports/policy');
    get.mockResolvedValueOnce({ data: view });
    await expect(evidenceExportsApi.get('5')).resolves.toEqual(view);
    expect(get).toHaveBeenLastCalledWith('/evidence-exports/5');
  });

  it('reads a reply that does not report the length of the file', async () => {
    get.mockResolvedValueOnce({ data: viewWithoutLength });
    await expect(evidenceExportsApi.get('5')).resolves.toEqual({ ...viewWithoutLength, mediaSeconds: null, incomplete: false });
  });

  it('requests an export and a download ticket', async () => {
    post.mockResolvedValueOnce({ data: view });
    await expect(evidenceExportsApi.request(range)).resolves.toEqual(view);
    expect(post).toHaveBeenLastCalledWith('/evidence-exports', range);
    post.mockResolvedValueOnce({ data: { url: '/x', fileName: 'a.mp4' } });
    await expect(evidenceExportsApi.ticket('5', 'a.mp4')).resolves.toEqual({ url: '/x', fileName: 'a.mp4' });
    expect(post).toHaveBeenLastCalledWith('/evidence-exports/5/download-ticket', { fileName: 'a.mp4' });
  });
});
