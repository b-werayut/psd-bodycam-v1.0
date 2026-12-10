import type { z } from 'zod';

import { api } from '@/lib/apiClient';
import { cameraSchema, type DeviceId } from '@/lib/deviceIdentity';
import { pagedSchema } from '@/lib/paged';
import { lastFixSchema, routeSchema, type RouteHistory } from './history.contract';
export type { RouteGap, RouteHistory, RouteStop, RouteTimelineItem } from './history.contract';

const cameraPageSchema = pagedSchema(cameraSchema);
export type CameraOption = z.infer<typeof cameraSchema>;

export const historyApi = {
  devices: async (): Promise<CameraOption[]> => {
    const out: CameraOption[] = [];
    for (let page = 1; ; page++) {
      const response = await api.get<unknown>('/devices', { params: { page, pageSize: 100 } });
      const { data, total } = cameraPageSchema.parse(response.data);
      out.push(...data);
      if (data.length === 0 || out.length >= total) return out;
    }
  },
  history: (deviceId: DeviceId, from: string, to: string): Promise<RouteHistory> =>
    api
      .get<unknown>(`/tracking/devices/${encodeURIComponent(deviceId)}/history`, { params: { from, to } })
      .then(({ data }) => routeSchema.parse(data)),
  lastFixAt: (deviceId: DeviceId, from: string, to: string): Promise<string | null> =>
    api
      .get<unknown>(`/tracking/devices/${encodeURIComponent(deviceId)}/last-fix`, { params: { from, to } })
      .then(({ data }) => lastFixSchema.parse(data).lastFixAt),
};
