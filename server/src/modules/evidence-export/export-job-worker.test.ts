import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import { Worker, type Processor, type Queue } from 'bullmq';
import { spawn } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queueConnection } from '../../common/queue/queue.constants';
import type { DrizzleDB } from '../../db/db.types';
import { EvidenceExportWorker } from './evidence-export.worker';
import type { EvidenceExportProcessor } from './evidence-export.processor';
import { EVIDENCE_EXPORT_JOBS } from './evidence-export-recovery';
import { requeueExports, type ExportJobData } from './export-job-worker';

vi.mock('bullmq', () => ({ Worker: vi.fn() }));
vi.mock('node:child_process', () => ({ spawn: vi.fn() }));
vi.mock('../../common/queue/queue.constants', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../common/queue/queue.constants')>(), queueConnection: vi.fn(),
}));

function setup(hasQueue = true) {
  const redis = Object.assign(new EventEmitter(), { disconnect: vi.fn() });
  const queueWorker = Object.assign(new EventEmitter(), { close: vi.fn<() => Promise<void>>().mockResolvedValue(undefined) });
  const ffmpeg = new EventEmitter();
  vi.mocked(queueConnection).mockReturnValue(redis as unknown as ReturnType<typeof queueConnection>);
  vi.mocked(Worker).mockImplementation(function () { return queueWorker as unknown as Worker; });
  vi.mocked(spawn).mockReturnValue(ffmpeg as unknown as ReturnType<typeof spawn>);
  const add = vi.fn();
  const queue = { add } as unknown as Queue<ExportJobData>;
  const processor = { process: vi.fn().mockResolvedValue(undefined), abortActive: vi.fn() };
  const update = vi.fn().mockResolvedValue([{ id: 31n }]);
  const lookup = vi.fn().mockResolvedValue([{ id: 32n }]);
  const db = {
    update: () => ({ set: () => ({ where: () => ({ returning: update }) }) }),
    select: () => ({ from: () => ({ where: () => ({ orderBy: lookup }) }) }),
  };
  const worker = new EvidenceExportWorker(
    db as unknown as DrizzleDB,
    processor as unknown as EvidenceExportProcessor,
    hasQueue ? queue : null,
  );
  return { worker, queueWorker, redis, ffmpeg, processor, update, lookup, add };
}

describe('EvidenceExportWorker', () => {
  const url = 'redis://127.0.0.1:6380';

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('REDIS_URL', url);
    vi.stubEnv('DATABASE_URL', 'postgres://localhost/evidence_test');
    vi.stubEnv('FFMPEG_PATH', 'test-ffmpeg');
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('rejects an export ID that is not a decimal database ID', async () => {
    const { worker, processor } = setup();
    await worker.onApplicationBootstrap();
    const runJob = vi.mocked(Worker).mock.calls[0][1] as Processor<ExportJobData, void>;

    await expect(Promise.resolve().then(() =>
      runJob({ data: { exportId: '0x10' } } as Parameters<typeof runJob>[0], undefined),
    )).rejects.toThrow(/exportId/);
    expect(processor.process).not.toHaveBeenCalled();
  });

  it('recovers queued exports on startup and processes their exact bigint IDs', async () => {
    const { worker, processor, redis, queueWorker, add } = setup();
    await worker.onApplicationBootstrap();

    expect(spawn).toHaveBeenCalledWith('test-ffmpeg', ['-version'], { stdio: 'ignore', windowsHide: true });
    expect(queueConnection).toHaveBeenCalledWith(url, 'worker');
    expect(Worker).toHaveBeenCalledWith('evidence-export', expect.any(Function), expect.objectContaining({
      connection: redis, prefix: 'bq-evidence_test', lockDuration: 120_000,
    }));
    expect(add).toHaveBeenCalledWith('export', { exportId: '32' }, { jobId: 'evidence-export-32' });
    expect(Logger.prototype.warn).toHaveBeenCalledWith('Failed 1 evidence export(s) stuck in Processing');
    expect(worker.isRunning()).toBe(true);

    const runJob = vi.mocked(Worker).mock.calls[0][1] as Processor<ExportJobData, void>;
    await runJob({ data: { exportId: '9007199254740993' } } as Parameters<typeof runJob>[0], undefined);
    expect(processor.process).toHaveBeenCalledWith(9007199254740993n);

    await worker.beforeApplicationShutdown();
    await worker.onApplicationShutdown();
    expect(worker.isRunning()).toBe(false);
    expect(processor.abortActive.mock.invocationCallOrder[0]).toBeLessThan(queueWorker.close.mock.invocationCallOrder[0]);
    expect(queueWorker.close).toHaveBeenCalledOnce();
    expect(redis.disconnect).toHaveBeenCalledOnce();
  });

  it('continues startup recovery without a Redis connection and reports a missing ffmpeg', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { worker, ffmpeg, add } = setup(false);
    vi.stubEnv('REDIS_URL', undefined);
    await worker.onApplicationBootstrap();
    ffmpeg.emit('error', new Error('ENOENT'));
    await worker.onApplicationShutdown();

    expect(queueConnection).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
    expect(Logger.prototype.warn).toHaveBeenCalledWith('Failed 1 evidence export(s) stuck in Processing');
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/ffmpeg not found \('test-ffmpeg'\)/));
  });

  it.each([[new Error('database offline'), 'Error'], ['database offline', 'error']])('logs failed recovery and queue events without leaking internal errors', async (failure, label) => {
    const { worker, update, redis, queueWorker } = setup();
    update.mockRejectedValueOnce(failure);
    queueWorker.close.mockRejectedValueOnce(new Error('already closed'));
    await worker.onApplicationBootstrap();

    redis.emit('error', new Error('Redis unavailable'));
    queueWorker.emit('error', new Error('queue unavailable'));
    queueWorker.emit('failed', { id: 'evidence-51' }, new TypeError('private detail'));
    queueWorker.emit('failed', undefined, new Error('private detail'));
    await worker.onApplicationShutdown();

    expect(Logger.prototype.warn).toHaveBeenCalledWith(`Recovery of evidence exports failed: ${label}`);
    expect(Logger.prototype.warn).toHaveBeenCalledWith('evidence-export queue Redis: Redis unavailable');
    expect(Logger.prototype.warn).toHaveBeenCalledWith('evidence-export queue: queue unavailable');
    expect(Logger.prototype.warn).toHaveBeenCalledWith('evidence-export job evidence-51 failed: TypeError');
    expect(Logger.prototype.warn).toHaveBeenCalledWith('evidence-export job ? failed: Error');
    expect(redis.disconnect).toHaveBeenCalledOnce();
  });

  it('disconnects a worker whose close stalls at shutdown', async () => {
    vi.useFakeTimers();
    const { worker, queueWorker, redis, update } = setup();
    queueWorker.close.mockReturnValue(new Promise(() => undefined));
    update.mockResolvedValue([]);
    await worker.onApplicationBootstrap();

    const done = worker.beforeApplicationShutdown();
    expect(redis.disconnect).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    await done;

    expect(redis.disconnect).toHaveBeenCalledOnce();
    expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.stringContaining('did not finish in 10000 ms'));
  });

  it('keeps requeuing exports after Redis rejects a job', async () => {
    const add = vi.fn().mockRejectedValueOnce('queue temporarily unavailable');
    const queue = { add } as unknown as Queue<ExportJobData>;
    const added = await requeueExports(queue, [1n, 2n], EVIDENCE_EXPORT_JOBS, new Logger('Export test'));

    expect(added).toBe(1);
    expect(add).toHaveBeenLastCalledWith('export', { exportId: '2' }, { jobId: 'evidence-export-2' });
    expect(Logger.prototype.warn).toHaveBeenCalledWith('Could not re-enqueue evidence export 1: error');
  });
});
