import { z } from 'zod';

import { api } from '@/lib/apiClient';

const userDeviceSchema = z.object({
  id: z.string(),
  installationId: z.string(),
  platform: z.number(),
  deviceName: z.string().nullable(),
  pushEnabled: z.boolean(),
  isRevoked: z.boolean(),
  lastSeenAt: z.string().nullable(),
  createdAt: z.string(),
  boundAt: z.string(),
  pinLocked: z.boolean(),
});
const userDeviceListSchema = z.object({ data: z.array(userDeviceSchema) });
const revokeDeviceResultSchema = z.object({
  id: z.string(),
  revoked: z.literal(true),
  revokedSessions: z.number(),
  revokedPushTokens: z.number(),
});

export type UserDeviceRow = z.infer<typeof userDeviceSchema>;
export type RevokeDeviceResult = z.infer<typeof revokeDeviceResultSchema>;

export const userDevicesApi = {
  listForUser: (userId: string) =>
    api.get<unknown>(`/users/${userId}/devices`).then(({ data }) => userDeviceListSchema.parse(data)),
  revokeForUser: (userId: string, deviceId: string) =>
    api.delete<unknown>(`/users/${userId}/devices/${deviceId}`).then(({ data }) => revokeDeviceResultSchema.parse(data)),
};
