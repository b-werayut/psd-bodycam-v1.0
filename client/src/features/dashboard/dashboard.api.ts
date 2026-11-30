import { api } from '@/lib/apiClient';

export type DashboardPlatformState = 'online' | 'offline' | 'unknown';

export type DashboardOverview = {
  generatedAt: string;
  cameras: { total: number; online: number; offline: number; unknown: number };
  activeSessions: {
    sessionId: string;
    deviceId: string;
    deviceCode: string;
    deviceName: string | null;
    platformState: DashboardPlatformState;
    startedAt: string;
    idleOrCharging: boolean;
  }[];
  workOrders: { planned: number; open: number; closedToday: number; cancelledToday: number };
  usage: {
    days: { date: string; usageSeconds: number; camerasUsed: number; sessions: number }[];
    topCameras: {
      deviceId: string;
      deviceCode: string;
      deviceName: string | null;
      usageSeconds: number;
      sessions: number;
    }[];
  };
};

export const dashboardApi = {
  overview: () => api.get<DashboardOverview>('/dashboard/overview').then((r) => r.data),
};
