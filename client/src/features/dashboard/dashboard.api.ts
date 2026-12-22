import { z } from 'zod';

import { api } from '@/lib/apiClient';

const count = z.number().int().nonnegative();
const platformStateSchema = z.enum(['online', 'offline', 'unknown']);
const cameraSchema = z.object({
  deviceId: z.string(),
  deviceCode: z.string(),
  deviceName: z.string().nullable(),
});
const overviewSchema = z.object({
  generatedAt: z.string(),
  cameras: z.object({ total: count, online: count, offline: count, unknown: count }),
  activeSessions: z.array(cameraSchema.extend({
    sessionId: z.string(),
    platformState: platformStateSchema,
    startedAt: z.string(),
    idleOrCharging: z.boolean(),
  })),
  workOrders: z.object({ planned: count, open: count, closedToday: count, cancelledToday: count }),
  usage: z.object({
    totalSessions: count.optional(),
    days: z.array(z.object({ date: z.string(), usageSeconds: z.number().nonnegative(), camerasUsed: count, sessions: count })),
    topCameras: z.array(cameraSchema.extend({ usageSeconds: z.number().nonnegative(), sessions: count })),
  }),
});

export type DashboardPlatformState = z.infer<typeof platformStateSchema>;
export type DashboardOverview = z.infer<typeof overviewSchema>;

export const dashboardApi = {
  overview: () => api.get<unknown>('/dashboard/overview').then(({ data }) => overviewSchema.parse(data)),
};
