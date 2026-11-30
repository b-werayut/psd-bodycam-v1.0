import type { DeviceDisplayState } from '@/components/status/deviceStateTone';
import { api } from '@/lib/apiClient';

export type PositionRow = {
  deviceId: string;
  deviceCode: string;
  name: string | null;
  lat: number | null;
  lng: number | null;
  speedKph: number | null;
  heading: number | null;
  lastFixAt: string | null;
  fixValid: boolean | null;
  platformState: DeviceDisplayState;
  platformStatusFetchedAt: string | null;
};

export type PositionsResponse = {
  data: PositionRow[];
  total: number;
  fixActiveSeconds: number;
};

export type GpsPoint = {
  deviceId: string;
  lat: number;
  lng: number;
  speedKph: number | null;
  heading: number | null;
  recordedAt: string;
  isValidFix: boolean;
};

export const trackingApi = {
  positions: () => api.get<PositionsResponse>('/tracking/positions').then((r) => r.data),
};
