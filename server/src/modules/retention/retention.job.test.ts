import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RedisLockService } from '../../common/lock/redis-lock.service';
import { RetentionJob, retentionOptions } from './retention.job';
import type { RetentionReport, RetentionService } from './retention.service';

const HOUR_MS = 3_600_000;
const report: RetentionReport = {
  now: '2026-12-01T20:30:00.000Z',
  cutoffs: {},
  tables: [{ table: 'Alerts', rows: 3, partitions: [] }],
};

function build(lockResult: 'run' | 'busy' = 'run') {
  const apply = vi.fn().mockResolvedValue(report);
  const service = { apply } as unknown as RetentionService;
  const withLock = vi.fn(async (_key: string, _ttl: number, run: () => Promise<unknown>) =>
    lockResult === 'run' ? run() : null,
  );
  const lock = { withLock } as unknown as RedisLockService;
  return { job: new RetentionJob(service, lock), apply, withLock };
}

describe('retentionOptions', () => {
  it('false / 0 / no disable, anything else enables', () => {
    for (const value of ['false', '0', 'no', 'FALSE', ' No ']) {
      expect(retentionOptions({ RETENTION_ENABLED: value }).enabled).toBe(false);
    }
    for (const value of [undefined, '', 'true', '1', 'yes']) {
      expect(retentionOptions({ RETENTION_ENABLED: value }).enabled).toBe(true);
    }
  });
});

describe('RetentionJob scheduling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
    delete process.env.RETENTION_ENABLED;
  });

  afterEach(() => {
    vi.useRealTimers();
    delete process.env.RETENTION_ENABLED;
  });

  it('bootstrap schedules the first run at the next 03:30 Bangkok and does not run apply immediately', async () => {
    const { job, apply } = build();
    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(apply).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10 * HOUR_MS + 29 * 60_000);
    expect(apply).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(new Date().toISOString()).toBe('2026-12-01T20:30:00.000Z');
    job.stop();
  });

  it('after a run it schedules the next one 24 h later', async () => {
    const { job, apply } = build();
    job.start();
    await vi.advanceTimersByTimeAsync(10.5 * HOUR_MS);
    expect(apply).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(24 * HOUR_MS - 1);
    expect(apply).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(apply).toHaveBeenCalledTimes(2);
    job.stop();
  });

  it('tick returns null when the lock is not acquired', async () => {
    const { job, apply, withLock } = build('busy');
    await expect(job.tick()).resolves.toBeNull();
    expect(apply).not.toHaveBeenCalled();
    expect(withLock).toHaveBeenCalledWith('retention:daily', 1800, expect.any(Function));
  });

  it('tick returns the report when the lock is acquired', async () => {
    const { job } = build();
    await expect(job.tick()).resolves.toBe(report);
  });

  it('keeps scheduling after a failed run', async () => {
    const { job, apply } = build();
    apply.mockRejectedValueOnce(new Error('boom'));
    job.start();
    await vi.advanceTimersByTimeAsync(10.5 * HOUR_MS);
    await vi.advanceTimersByTimeAsync(24 * HOUR_MS);
    expect(apply).toHaveBeenCalledTimes(2);
    job.stop();
  });

  it('logs a failure that is not an Error by its text and keeps scheduling', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { job, apply } = build();
    apply.mockRejectedValueOnce('database restarting');
    try {
      job.start();
      await vi.advanceTimersByTimeAsync(10.5 * HOUR_MS);
      expect(error).toHaveBeenCalledWith('Retention run failed: database restarting');
      await vi.advanceTimersByTimeAsync(24 * HOUR_MS);
      expect(apply).toHaveBeenCalledTimes(2);
    } finally {
      job.stop();
      error.mockRestore();
    }
  });

  it('stop() during a run lets the run finish and schedules nothing after it', async () => {
    const { job, apply } = build();
    let finish!: (value: RetentionReport) => void;
    apply.mockImplementationOnce(() => new Promise<RetentionReport>((resolve) => (finish = resolve)));
    job.start();
    await vi.advanceTimersByTimeAsync(10.5 * HOUR_MS);
    expect(apply).toHaveBeenCalledTimes(1);

    job.stop();
    finish(report);
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(48 * HOUR_MS);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('reports a skipped scheduled run and stays scheduled for the following day', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const { job, apply, withLock } = build('busy');
    try {
      job.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(10.5 * HOUR_MS);
      expect(log).toHaveBeenCalledWith('Retention skipped: lock held elsewhere or Redis unavailable');
      await vi.advanceTimersByTimeAsync(24 * HOUR_MS);
      expect(withLock).toHaveBeenCalledTimes(2);
      expect(apply).not.toHaveBeenCalled();
    } finally {
      job.onApplicationShutdown();
      log.mockRestore();
    }
  });

  it('stop clears the timer', async () => {
    const { job, apply } = build();
    job.start();
    job.stop();
    await vi.advanceTimersByTimeAsync(48 * HOUR_MS);
    expect(apply).not.toHaveBeenCalled();
  });

  it('logs only a start line and one total line per run; per-table lines come from the service', async () => {
    const log = vi.spyOn(Logger.prototype, 'log');
    const { job, apply } = build();
    apply.mockResolvedValue({
      now: '2026-12-01T20:30:00.000Z',
      cutoffs: {},
      tables: [
        { table: 'Alerts', rows: 3, partitions: [] },
        {
          table: 'WorkOrders',
          rows: 2,
          partitions: [],
          cascaded: { BookingJobs: 2, WorkOrderEvents: 4, TrackingSessions: 1 },
        },
        { table: 'GpsLocations', rows: 0, partitions: ['GpsLocations_202607'], partitionRows: 120, error: 'x' },
      ],
    } satisfies RetentionReport);
    job.start();
    await vi.advanceTimersByTimeAsync(10.5 * HOUR_MS);
    job.stop();

    const runLines = log.mock.calls.map(([message]) => String(message)).filter((m) => !m.startsWith('Retention next run'));
    expect(runLines).toEqual([
      'Retention run started',
      'Retention run finished: rows 5, cascaded 7, partitions 1, tables with errors 1, now 2026-12-01T20:30:00.000Z',
    ]);
    log.mockRestore();
  });

  it('disabled: bootstrap schedules nothing', async () => {
    process.env.RETENTION_ENABLED = 'false';
    const { job, apply } = build();
    job.onApplicationBootstrap();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(48 * HOUR_MS);
    expect(apply).not.toHaveBeenCalled();
  });
});
