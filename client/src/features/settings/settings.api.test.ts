import { describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { settingsApi } from './settings.api';

vi.mock('@/lib/apiClient', () => ({ api: { get: vi.fn(), patch: vi.fn() } }));

describe('settingsApi', () => {
  it('rejects a group whose settings are not an array', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { groups: [{ category: 'auth', items: null }], total: 1 } });

    await expect(settingsApi.list()).rejects.toThrow();
  });

  it('rejects a non-string normalized value after a write', async () => {
    vi.mocked(api.patch).mockResolvedValue({
      data: { key: 'auth.key', value: 2, valueType: 2, description: '', min: null, max: null },
    });

    await expect(settingsApi.update('auth.key', '2')).rejects.toThrow();
  });
});
