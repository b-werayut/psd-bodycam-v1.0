import { z } from 'zod';

import { downloadTicketSchema } from '@/features/evidence/evidenceExports.api';
import { api } from '@/lib/apiClient';
import { pagedSchema } from '@/lib/paged';

export const GPS_EXPORT_MAX_DEVICES = 30;
export const MY_GPS_EXPORTS_KEY = ['gps-exports', 'mine'] as const;

const gpsExportSchema = z.object({
  id: z.string().min(1),
  status: z.number().int(),
  progress: z.number(),
  fromDate: z.iso.date(),
  toDate: z.iso.date(),
  startAt: z.iso.datetime().optional(),
  endAt: z.iso.datetime().optional(),
  deviceCount: z.number().int().nonnegative(),
  rowCount: z.string().nullable(),
  fileName: z.string().nullable(),
  fileSizeBytes: z.string().nullable(),
  requestedAt: z.string(),
  expiresAt: z.string().nullable(),
  errorMessage: z.string().nullable(),
});
const gpsExportPageSchema = pagedSchema(gpsExportSchema);

export type GpsExportView = z.infer<typeof gpsExportSchema>;
export type GpsExportRequest = { deviceIds: string[]; startAt: string; endAt: string };

export const gpsExportsApi = {
  request: (body: GpsExportRequest) =>
    api.post<unknown>('/tracking/exports', body).then(({ data }) => gpsExportSchema.parse(data)),
  list: () => api.get<unknown>('/tracking/exports').then(({ data }) => gpsExportPageSchema.parse(data)),
  ticket: (id: string) =>
    api.post<unknown>(`/tracking/exports/${id}/download-ticket`).then(({ data }) => downloadTicketSchema.parse(data)),
};
