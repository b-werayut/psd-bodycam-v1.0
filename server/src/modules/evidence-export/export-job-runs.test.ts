import type { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../../db/db.types';
import { EVIDENCE_EXPORT_JOBS } from './evidence-export-recovery';
import { ExportRuns, recordExportFailure } from './export-job-runs';

const NEVER = 60_000;

afterEach(() => {
  vi.useRealTimers();
});

describe('ExportRuns', () => {
  it('aborts a running export with the timeout reason once its time is up', () => {
    vi.useFakeTimers();
    const runs = new ExportRuns();
    const timeout = new Error('timed out');
    const run = runs.begin(1n, 1_000, () => timeout);

    vi.advanceTimersByTime(999);
    expect(run.signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(run.signal.reason).toBe(timeout);
  });

  it('abortAll aborts every running export and marks the runs as stopping', () => {
    const runs = new ExportRuns();
    const first = runs.begin(1n, NEVER, () => new Error('timeout'));
    const second = runs.begin(2n, NEVER, () => new Error('timeout'));

    expect(runs.isStopping).toBe(false);
    runs.abortAll(() => new Error('shutdown'));

    expect(runs.isStopping).toBe(true);
    expect((first.signal.reason as Error).message).toBe('shutdown');
    expect((second.signal.reason as Error).message).toBe('shutdown');
    first.end();
    second.end();
  });

  it('a run that begins after abortAll starts aborted', () => {
    const runs = new ExportRuns();
    runs.abortAll(() => new Error('shutdown'));

    const run = runs.begin(3n, NEVER, () => new Error('timeout'));

    expect((run.signal.reason as Error).message).toBe('shutdown');
    run.end();
  });

  it('an ended run is neither timed out nor aborted later', () => {
    vi.useFakeTimers();
    const runs = new ExportRuns();
    const run = runs.begin(4n, 1_000, () => new Error('timeout'));

    run.end();
    vi.advanceTimersByTime(5_000);
    runs.abortAll(() => new Error('shutdown'));

    expect(run.signal.aborted).toBe(false);
  });
});

describe('recordExportFailure', () => {
  it.each([
    [new TypeError('database offline'), 'TypeError'],
    ['database offline', 'error'],
  ])('logs a status update that could not be written instead of throwing (%s)', async (failure, label) => {
    const logger = { error: vi.fn() } as unknown as Logger;
    const db = { update: () => ({ set: () => ({ where: () => Promise.reject(failure) }) }) } as unknown as DrizzleDB;

    await expect(recordExportFailure(db, EVIDENCE_EXPORT_JOBS, 5n, 'แปลงไฟล์ไม่สำเร็จ', logger)).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(`Could not record failure of evidence export 5 (${label})`);
  });
});
