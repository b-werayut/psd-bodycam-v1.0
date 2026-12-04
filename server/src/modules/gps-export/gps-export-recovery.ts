import { GPS_EXPORT, gpsExportJobId } from '../../common/queue/queue.constants';
import { GpsExports } from '../../db/schema';
import { evidenceStorage } from '../evidence-export/evidence-storage';
import type { ExportJobKind } from '../evidence-export/export-job-store';
import { gpsExportEnv } from './gps-export-env';

export const GPS_EXPORT_JOBS: ExportJobKind = {
  table: GpsExports,
  queueName: GPS_EXPORT,
  label: 'GPS export',
  jobId: gpsExportJobId,
  limits: () => gpsExportEnv(),
  fileDir: () => evidenceStorage().gpsExportDir(),
};
