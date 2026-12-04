import { exportJobLimits, type ExportJobLimits } from './export-job-env';

export type EvidenceExportEnv = ExportJobLimits & {
  ffmpegPath: string;
};

const EVIDENCE_EXPORT_BOUNDS = { maxConcurrency: 8, defaultTimeoutMinutes: 180, maxTimeoutMinutes: 1440 };

export function evidenceExportEnv(env: Record<string, string | undefined> = process.env): EvidenceExportEnv {
  return {
    ffmpegPath: (env.FFMPEG_PATH ?? '').trim() || 'ffmpeg',
    ...exportJobLimits(
      { concurrency: env.EVIDENCE_EXPORT_CONCURRENCY, timeoutMinutes: env.EVIDENCE_EXPORT_TIMEOUT_MINUTES },
      EVIDENCE_EXPORT_BOUNDS,
    ),
  };
}
