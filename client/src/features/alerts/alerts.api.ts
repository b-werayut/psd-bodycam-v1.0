import { api } from '@/lib/apiClient';
import type { Paged } from '@/lib/paged';

export type AlertStatus = 1 | 2 | 3;

export type AlertAction = 'acknowledge' | 'resolve';

export type AlertRow = {
  id: string;
  alertType: number;
  severity: number;
  status: number;
  title: string;
  message: string;
  device: { id: string; code: string | null; name: string | null } | null;
  occurredAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: { name: string } | null;
  resolvedAt: string | null;
  resolvedBy: { name: string } | null;
  resolvedBySystem: boolean;
  availableActions: AlertAction[];
};

export type AlertCounts = { new: number; acknowledged: number };

export type AlertListParams = { status: AlertStatus; page: number; pageSize: number };

export const alertsApi = {
  list: (params: AlertListParams) =>
    api
      .get<Paged<AlertRow>>('/alerts', {
        params: { status: params.status, page: params.page, pageSize: params.pageSize },
      })
      .then((r) => r.data),
  counts: () => api.get<AlertCounts>('/alerts/counts').then((r) => r.data),
  acknowledge: (id: string) => api.post<AlertRow>(`/alerts/${id}/ack`).then((r) => r.data),
  resolve: (id: string) => api.post<AlertRow>(`/alerts/${id}/resolve`).then((r) => r.data),
};
