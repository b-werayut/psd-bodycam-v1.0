export type ExportJobLimits = {
  concurrency: number;
  timeoutMinutes: number;
  timeoutMs: number;
};

export type ExportJobBounds = {
  maxConcurrency: number;
  defaultTimeoutMinutes: number;
  maxTimeoutMinutes: number;
};

export function positiveEnvNumber(raw: string | undefined, fallback: number): number {
  const value = Number((raw ?? '').trim());
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function exportJobLimits(
  raw: { concurrency: string | undefined; timeoutMinutes: string | undefined },
  bounds: ExportJobBounds,
): ExportJobLimits {
  const timeoutMinutes = Math.min(bounds.maxTimeoutMinutes, positiveEnvNumber(raw.timeoutMinutes, bounds.defaultTimeoutMinutes));
  return {
    concurrency: Math.min(bounds.maxConcurrency, Math.max(1, Math.floor(positiveEnvNumber(raw.concurrency, 1)))),
    timeoutMinutes,
    timeoutMs: timeoutMinutes * 60_000,
  };
}
