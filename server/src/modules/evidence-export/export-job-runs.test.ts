import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExportRuns } from './export-job-runs';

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
