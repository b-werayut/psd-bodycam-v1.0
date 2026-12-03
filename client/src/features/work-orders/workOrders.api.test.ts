import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { workOrdersApi } from './workOrders.api';

vi.mock('@/lib/apiClient', () => ({ api: { get: vi.fn() } }));

const get = vi.mocked(api.get);

describe('workOrdersApi', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('list sends only the filters that are set', async () => {
    get.mockResolvedValue({ data: { data: [], page: 1, pageSize: 20, total: 0 } });
    await expect(workOrdersApi.list({ page: 1, pageSize: 20 })).resolves.toEqual({ data: [], page: 1, pageSize: 20, total: 0 });
    expect(get).toHaveBeenLastCalledWith('/work-orders', { params: { page: 1, pageSize: 20 } });
    await workOrdersApi.list({ deviceId: '7', status: 6, q: 'WO-1', page: 2, pageSize: 10 });
    expect(get).toHaveBeenLastCalledWith('/work-orders', {
      params: { deviceId: '7', status: 6, q: 'WO-1', page: 2, pageSize: 10 },
    });
  });

  it('detail, cameras and events read their own endpoints and unwrap the data', async () => {
    get.mockResolvedValueOnce({ data: { id: '11' } });
    await expect(workOrdersApi.detail('11')).resolves.toEqual({ id: '11' });
    expect(get).toHaveBeenLastCalledWith('/work-orders/11');
    get.mockResolvedValueOnce({ data: { data: [{ deviceRef: 'CAM-A' }] } });
    await expect(workOrdersApi.cameras('11')).resolves.toEqual([{ deviceRef: 'CAM-A' }]);
    expect(get).toHaveBeenLastCalledWith('/work-orders/11/cameras');
    get.mockResolvedValueOnce({ data: { data: [{ id: '1' }] } });
    await expect(workOrdersApi.events('11')).resolves.toEqual([{ id: '1' }]);
    expect(get).toHaveBeenLastCalledWith('/work-orders/11/events');
  });
});
