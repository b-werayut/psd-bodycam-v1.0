import { z } from 'zod';

import { api } from '@/lib/apiClient';
import { pagedSchema } from '@/lib/paged';

export const AUDIT_RESULT = { SUCCESS: 1, FAILURE: 2 } as const;

const auditRowSchema = z.object({
  id: z.string(),
  occurredAt: z.string(),
  userId: z.string().nullable(),
  actorUsername: z.string().nullable(),
  actorRole: z.string().nullable(),
  action: z.string(),
  resourceType: z.string().nullable(),
  resourceId: z.string().nullable(),
  result: z.number().int(),
  httpMethod: z.string().nullable(),
  requestPath: z.string().nullable(),
  ip: z.string().nullable(),
  correlationId: z.string().nullable(),
});
const auditPageSchema = pagedSchema(auditRowSchema);
const actionsSchema = z.object({ data: z.array(z.string()), total: z.number().int().nonnegative() });

export type AuditRow = z.infer<typeof auditRowSchema>;

export type AuditFilters = {
  page: number;
  pageSize: number;
  search?: string | undefined;
  userId?: string;
  action?: string | undefined;
  resourceType?: string;
  result?: number | undefined;
  from?: string | undefined;
  to?: string | undefined;
};

export const auditApi = {
  list: (filters: AuditFilters) =>
    api
      .get<unknown>('/audit-logs', {
        params: {
          page: filters.page,
          pageSize: filters.pageSize,
          ...(filters.search ? { search: filters.search } : {}),
          ...(filters.userId ? { userId: filters.userId } : {}),
          ...(filters.action ? { action: filters.action } : {}),
          ...(filters.resourceType ? { resourceType: filters.resourceType } : {}),
          ...(filters.result ? { result: filters.result } : {}),
          ...(filters.from ? { from: filters.from } : {}),
          ...(filters.to ? { to: filters.to } : {}),
        },
      })
      .then(({ data }) => auditPageSchema.parse(data)),
  actions: () =>
    api.get<unknown>('/audit-logs/actions').then(({ data }) => actionsSchema.parse(data).data),
};
