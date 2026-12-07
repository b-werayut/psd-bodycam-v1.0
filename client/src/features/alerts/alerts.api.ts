import { z } from 'zod';

import { api } from '@/lib/apiClient';
import { pagedSchema } from '@/lib/paged';

export type AlertStatus = 1 | 2 | 3;

const actorSchema = z.object({ name: z.string() }).nullable();
const actionSchema = z.enum(['acknowledge', 'resolve']);
const rowSchema = z.object({
  id: z.string(),
  alertType: z.number().int(),
  severity: z.number().int(),
  status: z.number().int(),
  title: z.string(),
  message: z.string(),
  device: z.object({ id: z.string(), code: z.string().nullable(), name: z.string().nullable() }).nullable(),
  occurredAt: z.string(),
  acknowledgedAt: z.string().nullable(),
  acknowledgedBy: actorSchema,
  resolvedAt: z.string().nullable(),
  resolvedBy: actorSchema,
  resolvedBySystem: z.boolean(),
  availableActions: z.array(actionSchema),
});
const pageSchema = pagedSchema(rowSchema);
const countsSchema = z.object({ new: z.number().int().nonnegative(), acknowledged: z.number().int().nonnegative() });

export type AlertAction = z.infer<typeof actionSchema>;
export type AlertRow = z.infer<typeof rowSchema>;
export type AlertCounts = z.infer<typeof countsSchema>;

export type AlertListParams = { status: AlertStatus; page: number; pageSize: number };

export const alertsApi = {
  list: (params: AlertListParams) =>
    api
      .get<unknown>('/alerts', {
        params: { status: params.status, page: params.page, pageSize: params.pageSize },
      })
      .then(({ data }) => pageSchema.parse(data)),
  counts: () => api.get<unknown>('/alerts/counts').then(({ data }) => countsSchema.parse(data)),
  acknowledge: (id: string) => api.post<unknown>(`/alerts/${id}/ack`).then(({ data }) => rowSchema.parse(data)),
  resolve: (id: string) => api.post<unknown>(`/alerts/${id}/resolve`).then(({ data }) => rowSchema.parse(data)),
};
