import { z } from 'zod';

import { api } from '@/lib/apiClient';

export const EVIDENCE_EXPORT_STATUS = {
  QUEUED: 1,
  PROCESSING: 2,
  READY: 3,
  FAILED: 4,
  EXPIRED: 5,
} as const;

export const evidenceExportStatusSchema = z.literal(Object.values(EVIDENCE_EXPORT_STATUS));
export type EvidenceExportStatus = z.infer<typeof evidenceExportStatusSchema>;

const evidenceExportSchema = z.object({
  id: z.string(),
  status: z.number().int(),
  progress: z.number(),
  fileName: z.string().nullable(),
  fileSizeBytes: z.string().nullable(),
  startAt: z.string(),
  endAt: z.string(),
  expiresAt: z.string().nullable(),
  errorMessage: z.string().nullable(),
  mediaSeconds: z.number().nullable().default(null),
  incomplete: z.boolean().default(false),
});
const policySchema = z.object({ maxMinutes: z.number().int().positive() });
export const downloadTicketSchema = z.object({ url: z.string().min(1), fileName: z.string().min(1) });

export type EvidenceExportView = z.infer<typeof evidenceExportSchema>;
export type EvidenceExportPolicy = z.infer<typeof policySchema>;
export type DownloadTicket = z.infer<typeof downloadTicketSchema>;
export type EvidenceExportRequest = { deviceCode: string; startAt: string; endAt: string };

export const evidenceExportsApi = {
  policy: () => api.get<unknown>('/evidence-exports/policy').then(({ data }) => policySchema.parse(data)),
  request: (payload: EvidenceExportRequest) =>
    api.post<unknown>('/evidence-exports', payload).then(({ data }) => evidenceExportSchema.parse(data)),
  get: (id: string) => api.get<unknown>(`/evidence-exports/${id}`).then(({ data }) => evidenceExportSchema.parse(data)),
  ticket: (id: string, fileName: string) =>
    api.post<unknown>(`/evidence-exports/${id}/download-ticket`, { fileName }).then(({ data }) => downloadTicketSchema.parse(data)),
};
