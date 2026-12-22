import { describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { dashboardApi, type DashboardOverview } from './dashboard.api';

vi.mock('@/lib/apiClient', () => ({
  api: { get: vi.fn() },
}));

describe('dashboardApi', () => {
  it('rejects an incomplete dashboard response', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { generatedAt: '2026-12-02T10:00:00.000Z' } });

    await expect(dashboardApi.overview()).rejects.toThrow();
  });

  it('reads the overview body', async () => {
    const camera = { deviceId: '41', deviceCode: 'CAM-41', deviceName: null };
    const body: DashboardOverview = {
      generatedAt: '2026-12-02T10:00:00.000Z',
      cameras: { total: 1, online: 1, offline: 0, unknown: 0 },
      activeSessions: [{
        ...camera, sessionId: '5', platformState: 'online', startedAt: '2026-12-02T09:30:00.000Z',
        idleOrCharging: false,
      }],
      workOrders: { planned: 0, open: 1, closedToday: 0, cancelledToday: 0 },
      usage: {
        totalSessions: 1,
        days: [{ date: '2026-12-02', usageSeconds: 1800, camerasUsed: 1, sessions: 1 }],
        topCameras: [{ ...camera, usageSeconds: 1800, sessions: 1 }],
      },
    };
    vi.mocked(api.get).mockResolvedValue({ data: body });

    await expect(dashboardApi.overview()).resolves.toEqual(body);
    expect(api.get).toHaveBeenCalledWith('/dashboard/overview');
  });
});
