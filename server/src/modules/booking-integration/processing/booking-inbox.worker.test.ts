import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import { Worker, type Processor } from 'bullmq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queueConnection, type BookingInboxJob } from '../../../common/queue/queue.constants';
import type { BookingInboxProcessor, InboxOutcome } from './booking-inbox.processor';
import { BookingInboxWorker } from './booking-inbox.worker';

vi.mock('bullmq', () => ({ Worker: vi.fn() }));
vi.mock('../../../common/queue/queue.constants', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../common/queue/queue.constants')>(),
  queueConnection: vi.fn(),
}));

function setup() {
  const redis = Object.assign(new EventEmitter(), { disconnect: vi.fn() });
  const queue = Object.assign(new EventEmitter(), { close: vi.fn<() => Promise<void>>().mockResolvedValue(undefined) });
  vi.mocked(queueConnection).mockReturnValue(redis as unknown as ReturnType<typeof queueConnection>);
  vi.mocked(Worker).mockImplementation(function () { return queue as unknown as Worker; });
  const processInbox = vi.fn<BookingInboxProcessor['process']>().mockResolvedValue('processed');
  const worker = new BookingInboxWorker({ process: processInbox } as unknown as BookingInboxProcessor);
  return { redis, queue, processInbox, worker };
}

describe('BookingInboxWorker', () => {
  const url = 'redis://127.0.0.1:6380';

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('REDIS_URL', url);
    vi.stubEnv('DATABASE_URL', 'postgres://localhost/inbox_test');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('leaves the queue disabled when REDIS_URL is missing and shuts down cleanly', async () => {
    vi.stubEnv('REDIS_URL', undefined);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { worker } = setup();
    worker.onApplicationBootstrap();
    await worker.onApplicationShutdown();

    expect(worker.isRunning()).toBe(false);
    expect(warn).toHaveBeenCalledWith('REDIS_URL is not set, so the booking-inbox queue is not started');
    expect(queueConnection).not.toHaveBeenCalled();
  });

  it('runs a queued inbox row by its exact bigint ID, 4 at a time, and closes the queue once', async () => {
    const { worker, processInbox, queue, redis } = setup();
    worker.onApplicationBootstrap();

    expect(worker.isRunning()).toBe(true);
    expect(queueConnection).toHaveBeenCalledWith(url, 'worker');
    expect(Worker).toHaveBeenCalledWith('booking-inbox', expect.any(Function), {
      connection: redis, prefix: 'bq-inbox_test', concurrency: 4,
    });
    const processJob = vi.mocked(Worker).mock.calls[0]![1] as Processor<BookingInboxJob, InboxOutcome>;
    const job = { data: { inboxId: '9007199254740993' } } as Parameters<typeof processJob>[0];
    await expect(processJob(job, undefined)).resolves.toBe('processed');
    expect(processInbox).toHaveBeenCalledWith(9007199254740993n);

    await worker.beforeApplicationShutdown();
    await worker.onApplicationShutdown();
    expect(queue.close).toHaveBeenCalledTimes(1);
    expect(redis.disconnect).toHaveBeenCalledTimes(1);
  });

  it('reports Redis and BullMQ errors, including failed jobs with no ID', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { worker, queue, redis } = setup();
    worker.onApplicationBootstrap();
    redis.emit('error', new Error('Redis disconnected'));
    queue.emit('error', new Error('worker unavailable'));
    queue.emit('failed', { id: 'inbox-17' }, new Error('mapping failed'));
    queue.emit('failed', undefined, new Error('malformed job'));
    await worker.onApplicationShutdown();

    expect(warn.mock.calls.flat()).toEqual([
      'booking-inbox queue Redis: Redis disconnected',
      'booking-inbox queue: worker unavailable',
      'booking-inbox job inbox-17 failed: Error: mapping failed',
      'booking-inbox job ? failed: Error: malformed job',
    ]);
  });

  it('disconnects even when BullMQ rejects close()', async () => {
    const { worker, queue, redis } = setup();
    queue.close.mockRejectedValue(new Error('BullMQ disconnected'));
    worker.onApplicationBootstrap();

    await expect(worker.onApplicationShutdown()).resolves.toBeUndefined();
    expect(redis.disconnect).toHaveBeenCalledOnce();
  });

  it('disconnects a stalled worker after the close deadline', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { worker, queue, redis } = setup();
    queue.close.mockReturnValue(new Promise(() => undefined));
    worker.onApplicationBootstrap();

    const shutdown = worker.beforeApplicationShutdown();
    await vi.advanceTimersByTimeAsync(9_999);
    expect(redis.disconnect).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await shutdown;

    expect(redis.disconnect).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith('Closing booking-inbox queue did not finish in 10000 ms, disconnecting');
  });
});
