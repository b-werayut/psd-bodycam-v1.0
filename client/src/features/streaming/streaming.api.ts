import { z } from 'zod';

import { api } from '@/lib/apiClient';
import { cameraSchema, type DeviceCode, type DeviceId } from '@/lib/deviceIdentity';
import { pagedSchema } from '@/lib/paged';

const wallDeviceSchema = cameraSchema.extend({
  platformState: z.enum(['online', 'offline', 'unknown']),
  platformStatusFetchedAt: z.string().nullable().optional(),
  status: z.number().int(),
  streamingEnabled: z.boolean(),
});
const devicePageSchema = pagedSchema(wallDeviceSchema);
export type WallDevice = z.infer<typeof wallDeviceSchema>;

export const STREAM_STATUS = { REQUESTED: 1, ACTIVE: 2, ENDED: 3, FAILED: 4 } as const;
export const STREAM_END_REASON = { USER_STOPPED: 1, EXPIRED: 2, VENDOR_ERROR: 3, POLICY_DISABLED: 4, SESSION_CUT: 5 } as const;

export const RECORDINGS_SEARCH_TIMEOUT_MS = 35_000;

const liveSessionSchema = z.object({
  sessionToken: z.string().min(1),
  protocol: z.number().int(),
  device: z.object({ id: z.string(), deviceCode: z.string(), deviceName: z.string().nullable() }),
  channel: z.number().int(),
  playbackUrl: z.string().min(1),
  idleTimeoutSeconds: z.number().int(),
});
export type LiveSession = z.infer<typeof liveSessionSchema>;

const streamSessionSchema = z.object({
  sessionToken: z.string().min(1),
  deviceId: z.string(),
  status: z.number().int(),
  channel: z.number().int(),
  protocol: z.number().int(),
  requestedAt: z.string(),
  startedAt: z.string().nullable(),
  lastAccessAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  durationSeconds: z.number().nullable(),
  endReason: z.number().int().nullable(),
  errorMessage: z.string().nullable(),
  sessionType: z.literal([1, 2]),
});
const sessionsSchema = z.object({ data: z.array(streamSessionSchema), limit: z.number().int().nonnegative() });
const stopSchema = z.object({ success: z.literal(true) });
export type StreamSessionRow = z.infer<typeof streamSessionSchema>;

const recordingFileSchema = z.object({
  startAt: z.string(),
  endAt: z.string(),
  durationSeconds: z.number(),
  workOrder: z.object({ id: z.string(), workOrderNo: z.string() }).nullable(),
});
const recordingsResultSchema = z.object({ data: z.array(recordingFileSchema), from: z.string(), to: z.string() });
export type RecordingFile = z.infer<typeof recordingFileSchema>;
export type RecordingsResult = z.infer<typeof recordingsResultSchema>;

export const streamingApi = {
  devices: async (): Promise<WallDevice[]> => {
    const devices: WallDevice[] = [];
    for (let page = 1; ; page += 1) {
      const response = await api.get<unknown>('/devices', { params: { page, pageSize: 100 } });
      const { data, total } = devicePageSchema.parse(response.data);
      devices.push(...data);
      if (data.length === 0 || devices.length >= total) return devices;
    }
  },
  startLive: (payload: { DeviceCode: DeviceCode; Channel?: number }) =>
    api.post<unknown>('/streams/live', { deviceCode: payload.DeviceCode, channel: payload.Channel ?? 1 })
      .then(({ data }) => liveSessionSchema.parse(data)),
  startPlayback: (payload: { DeviceCode: DeviceCode; StartAt: string; EndAt: string; Channel?: number }) =>
    api.post<unknown>('/streams/playback', {
      deviceCode: payload.DeviceCode, startAt: payload.StartAt, endAt: payload.EndAt, channel: payload.Channel ?? 1,
    }).then(({ data }) => liveSessionSchema.parse(data)),
  recordings: (query: { deviceId: DeviceId; from: string; to: string }) =>
    api
      .get<unknown>('/streams/recordings', { params: query, timeout: RECORDINGS_SEARCH_TIMEOUT_MS })
      .then(({ data }) => recordingsResultSchema.parse(data)),
  stopLive: (token: string) => api.post<unknown>(`/streams/${encodeURIComponent(token)}/stop`).then(({ data }) => stopSchema.parse(data)),
  mySessions: () => api.get<unknown>('/streams/sessions').then(({ data }) => sessionsSchema.parse(data)),
};
