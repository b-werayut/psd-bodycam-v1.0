import { Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../../db/db.types';
import { EvidenceCleanupJob } from './evidence-cleanup.job';
import { EXPORT_CLEANUP_INTERVAL_MS } from './export-job-cleanup';
import type { ExportJobData } from './export-job-worker';

describe('EvidenceCleanupJob scheduling', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([[new TypeError('DB unavailable'), 'TypeError'], ['DB unavailable', 'error']])('retries a failed initial sweep by the next interval', async (failure, label) => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const queryReady = vi.fn().mockRejectedValueOnce(failure).mockResolvedValue([]);
    const db = {
      select: () => ({ from: () => ({ where: queryReady }) }),
      update: () => ({ set: () => ({ where: () => ({ returning: async () => [] }) }) }),
    } as unknown as DrizzleDB;
    const job = new EvidenceCleanupJob(db);
    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(queryReady).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(`Cleanup of evidence exports failed, retrying next round: ${label}`);

    await vi.advanceTimersByTimeAsync(EXPORT_CLEANUP_INTERVAL_MS);
    expect(queryReady).toHaveBeenCalledTimes(2);
    await job.onApplicationShutdown();
    await vi.advanceTimersByTimeAsync(EXPORT_CLEANUP_INTERVAL_MS);
    expect(queryReady).toHaveBeenCalledTimes(2);
  });

  it('waits for a running cleanup before shutdown and leaves later rounds canceled', async () => {
    let finish!: (rows: []) => void;
    const pending = new Promise<[]>((resolve) => { finish = resolve; });
    const queryReady = vi.fn().mockReturnValue(pending);
    const db = {
      select: () => ({ from: () => ({ where: queryReady }) }),
      update: () => ({ set: () => ({ where: () => ({ returning: async () => [] }) }) }),
    } as unknown as DrizzleDB;
    const job = new EvidenceCleanupJob(db);
    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    const completed = vi.fn();
    const shutdown = job.beforeApplicationShutdown().then(completed);

    await vi.advanceTimersByTimeAsync(EXPORT_CLEANUP_INTERVAL_MS);
    expect(completed).not.toHaveBeenCalled();
    finish([]);
    await shutdown;
    await vi.advanceTimersByTimeAsync(EXPORT_CLEANUP_INTERVAL_MS);
    expect(queryReady).toHaveBeenCalledOnce();
  });

  it.each([[new TypeError('DB unavailable'), 'TypeError'], ['DB unavailable', 'error']])('reports a failed requeue lookup and leaves the queue alone', async (failure, label) => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const db = { select: () => ({ from: () => ({ where: () => ({ orderBy: () => Promise.reject(failure) }) }) }) };
    const add = vi.fn();
    const job = new EvidenceCleanupJob(db as unknown as DrizzleDB, { add } as unknown as Queue<ExportJobData>);

    await expect(job.requeueStale()).resolves.toBe(0);
    expect(add).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(`Could not list stale queued evidence exports: ${label}`);
  });
});
