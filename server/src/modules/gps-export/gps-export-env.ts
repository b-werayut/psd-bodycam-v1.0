import { exportJobLimits, positiveEnvNumber, type ExportJobLimits } from '../evidence-export/export-job-env';

export type GpsExportEnv = ExportJobLimits & {
  minFreeBytes: number;
};

const GPS_EXPORT_BOUNDS = { maxConcurrency: 4, defaultTimeoutMinutes: 60, maxTimeoutMinutes: 1440 };
const DEFAULT_MIN_FREE_MB = 2048;
const BYTES_PER_MB = 1024 * 1024;

export function gpsExportEnv(env: Record<string, string | undefined> = process.env): GpsExportEnv {
  return {
    ...exportJobLimits(
      { concurrency: env.GPS_EXPORT_CONCURRENCY, timeoutMinutes: env.GPS_EXPORT_TIMEOUT_MINUTES },
      GPS_EXPORT_BOUNDS,
    ),
    minFreeBytes: Math.floor(positiveEnvNumber(env.GPS_EXPORT_MIN_FREE_MB, DEFAULT_MIN_FREE_MB) * BYTES_PER_MB),
  };
}
