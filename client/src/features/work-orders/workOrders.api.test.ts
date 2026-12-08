import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { workOrdersApi } from './workOrders.api';

vi.mock('@/lib/apiClient', () => ({ api: { get: vi.fn() } }));

const get = vi.mocked(api.get);
const camera = {
  deviceRef: 'CAM-A', deviceId: '7', deviceCode: 'SIM-0007', name: null,
  platformState: 'online', platformStatusFetchedAt: null, fromSession: false,
};
const booking = {
  id: '21', externalJobNo: null, doNo: null, shNo: null, plannedStartAt: null, plannedEndAt: null,
  siteName: null, detail: false,
};
const row = {
  id: '11', workOrderNo: 'WO-0011', title: 'ตรวจพื้นที่', status: 6, needsReview: false,
  team: null, leader: null, booking, workWindow: null, openedAt: null, closedAt: null,
  lastActivityAt: null, cameras: [camera], rowVersion: 1,
};
const detail = { ...row, closeReason: null, reviewReasons: [], note: null, availableActions: [] };
const event = {
  id: '1', eventType: 1, fromStatus: null, toStatus: 6, source: 2, actorUserId: null,
  trackingSessionId: null, reason: null, detail: null, occurredAt: '2026-11-25T01:00:00.000Z',
};

describe('workOrdersApi', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('list sends only the filters that are set', async () => {
    get.mockResolvedValue({ data: { data: [], page: 1, pageSize: 20, total: 0 } });
    await expect(workOrdersApi.list({ page: 1, pageSize: 20 })).resolves.toEqual({ data: [], page: 1, pageSize: 20, total: 0 });
    expect(get).toHaveBeenLastCalledWith('/work-orders', { params: { page: 1, pageSize: 20 } });
    await workOrdersApi.list({ deviceId: '7', status: 6, cameraStatus: 'offline', q: 'WO-1', page: 2, pageSize: 10 });
    expect(get).toHaveBeenLastCalledWith('/work-orders', {
      params: { deviceId: '7', status: 6, cameraStatus: 'offline', q: 'WO-1', page: 2, pageSize: 10 },
    });
  });

  it('detail, cameras and events read their own endpoints and unwrap the data', async () => {
    get.mockResolvedValueOnce({ data: detail });
    await expect(workOrdersApi.detail('11')).resolves.toEqual(detail);
    expect(get).toHaveBeenLastCalledWith('/work-orders/11');
    get.mockResolvedValueOnce({ data: { data: [camera] } });
    await expect(workOrdersApi.cameras('11')).resolves.toEqual([camera]);
    expect(get).toHaveBeenLastCalledWith('/work-orders/11/cameras');
    get.mockResolvedValueOnce({ data: { data: [event] } });
    await expect(workOrdersApi.events('11')).resolves.toEqual([event]);
    expect(get).toHaveBeenLastCalledWith('/work-orders/11/events');
  });

  it('keeps the status code in the response so the view can handle a new status', async () => {
    const page = { data: [{ ...row, status: 99 }], page: 1, pageSize: 20, total: 1 };
    get.mockResolvedValueOnce({ data: page });

    await expect(workOrdersApi.list({ page: 1, pageSize: 20 })).resolves.toEqual(page);
  });

  it.each([
    ['list with an invalid nested row', { data: [{ ...row, title: null }], page: 1, pageSize: 20, total: 1 },
      () => workOrdersApi.list({ page: 1, pageSize: 20 })],
    ['detail with only summary fields marked full', { ...detail, booking: { ...booking, detail: true } },
      () => workOrdersApi.detail('11')],
    ['cameras with an unsupported platform state', { data: [{ ...camera, platformState: 'other' }] },
      () => workOrdersApi.cameras('11')],
    ['events with an invalid timestamp', { data: [{ ...event, occurredAt: 'yesterday' }] },
      () => workOrdersApi.events('11')],
  ] as const)('rejects a malformed %s', async (_name, payload, request) => {
    get.mockResolvedValueOnce({ data: payload });

    await expect(request()).rejects.toThrow();
  });
});
