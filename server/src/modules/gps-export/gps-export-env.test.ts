import { describe, expect, it } from 'vitest';
import { gpsExportEnv } from './gps-export-env';

const MB = 1024 * 1024;

describe('gpsExportEnv', () => {
  it('defaults: concurrency 1, 60 minutes, 2048 MB free', () => {
    expect(gpsExportEnv({})).toEqual({ concurrency: 1, timeoutMinutes: 60, timeoutMs: 3_600_000, minFreeBytes: 2048 * MB });
  });

  it('caps concurrency at 4 and the timeout at 1440 minutes', () => {
    const env = gpsExportEnv({ GPS_EXPORT_CONCURRENCY: '9', GPS_EXPORT_TIMEOUT_MINUTES: '5000' });
    expect(env.concurrency).toBe(4);
    expect(env.timeoutMinutes).toBe(1440);
    expect(env.timeoutMs).toBe(1440 * 60_000);
  });

  it('reads valid values', () => {
    const env = gpsExportEnv({ GPS_EXPORT_CONCURRENCY: ' 2 ', GPS_EXPORT_TIMEOUT_MINUTES: '90', GPS_EXPORT_MIN_FREE_MB: '512' });
    expect(env).toEqual({ concurrency: 2, timeoutMinutes: 90, timeoutMs: 5_400_000, minFreeBytes: 512 * MB });
  });

  it('junk, zero and negative values fall back to the defaults', () => {
    expect(
      gpsExportEnv({ GPS_EXPORT_CONCURRENCY: 'abc', GPS_EXPORT_TIMEOUT_MINUTES: '-5', GPS_EXPORT_MIN_FREE_MB: '0' }),
    ).toEqual(gpsExportEnv({}));
    expect(gpsExportEnv({ GPS_EXPORT_CONCURRENCY: '0', GPS_EXPORT_MIN_FREE_MB: 'lots' })).toEqual(gpsExportEnv({}));
  });
});
