import type { DownloadTicket } from '@/features/evidence/evidenceExports.api';
import { api } from '@/lib/apiClient';
import type { Paged } from '@/lib/paged';

export const GPS_EXPORT_MAX_DEVICES = 30;
export const MY_GPS_EXPORTS_KEY = ['gps-exports', 'mine'] as const;

export type GpsExportView = {
  id: string;
  status: number;
  progress: number;
  fromDate: string;
  toDate: string;
  deviceCount: number;
  rowCount: string | null;
  fileName: string | null;
  fileSizeBytes: string | null;
  requestedAt: string;
  expiresAt: string | null;
  errorMessage: string | null;
};

export type GpsExportRequest = { deviceIds: string[]; fromDate: string; toDate: string };

export const gpsExportsApi = {
  request: (body: GpsExportRequest) => api.post<GpsExportView>('/tracking/exports', body).then((r) => r.data),
  list: () => api.get<Paged<GpsExportView>>('/tracking/exports').then((r) => r.data),
  ticket: (id: string) => api.post<DownloadTicket>(`/tracking/exports/${id}/download-ticket`).then((r) => r.data),
};
