import { useQuery } from '@tanstack/react-query';

import { isPending, stateOfStatus } from '@/features/evidence/evidenceDownload';
import { MY_GPS_EXPORTS_KEY, gpsExportsApi, type GpsExportView } from './gpsExports.api';

const POLL_MS = 2000;

export const hasPendingGpsExport = (rows: readonly GpsExportView[] | undefined): boolean =>
  rows?.some((row) => isPending(stateOfStatus(row.status))) ?? false;

export function useMyGpsExports() {
  return useQuery({
    queryKey: MY_GPS_EXPORTS_KEY,
    queryFn: () => gpsExportsApi.list(),
    refetchInterval: (query) => (hasPendingGpsExport(query.state.data?.data) ? POLL_MS : false),
  });
}
