import { z } from 'zod';

import { api } from '@/lib/apiClient';
import { cameraSchema } from '@/lib/deviceIdentity';
import { pagedSchema } from '@/lib/paged';

const PAGE_SIZE = 100;

export const DEVICE_STATUS_RETIRED = 4;

const deviceRowSchema = cameraSchema.extend({
  vendorDeviceId: z.string(),
  model: z.string().nullable(),
  serialNo: z.string().nullable(),
  status: z.number().int(),
  platformState: z.enum(['online', 'offline', 'unknown']),
  platformStatusFetchedAt: z.string().nullable(),
  vendorSeenAt: z.string().nullable(),
  vendorMissingSince: z.string().nullable(),
  lastFixAt: z.string().nullable(),
});
const devicePageSchema = pagedSchema(deviceRowSchema);
export type DeviceRow = z.infer<typeof deviceRowSchema>;

const syncResultSchema = z.object({
  vendorTotal: z.number().int().nonnegative(),
  complete: z.boolean(),
  created: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  missing: z.number().int().nonnegative(),
  reappeared: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  createdCodes: z.array(z.string()),
  missingCodes: z.array(z.string()),
  reappearedCodes: z.array(z.string()),
  skippedItems: z.array(z.object({ vendorDeviceId: z.string(), reason: z.string() })),
});
export type DeviceSyncResult = z.infer<typeof syncResultSchema>;

export const devicesApi = {
  all: async (): Promise<DeviceRow[]> => {
    const rows: DeviceRow[] = [];
    for (let page = 1; ; page += 1) {
      const response = await api.get<unknown>('/devices', { params: { page, pageSize: PAGE_SIZE } });
      const { data, total } = devicePageSchema.parse(response.data);
      rows.push(...data);
      if (data.length === 0 || rows.length >= total) return rows;
    }
  },
  sync: () => api.post<unknown>('/devices/sync').then(({ data }) => syncResultSchema.parse(data)),
};
