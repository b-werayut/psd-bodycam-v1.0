import { api } from '@/lib/apiClient';
import { positionsSchema } from './tracking.contract';

export type { GpsPoint } from '@/lib/realtimeEvents';
export type { PositionRow, PositionsResponse } from './tracking.contract';

export const trackingApi = {
  positions: () => api.get<unknown>('/tracking/positions').then(({ data }) => positionsSchema.parse(data)),
};
