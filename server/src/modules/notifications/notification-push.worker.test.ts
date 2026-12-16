import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import { Worker, type Processor } from 'bullmq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queueConnection, type NotificationPushJob } from '../../common/queue/queue.constants';
import type { AuthCodePushService } from './auth-code-push.service';
import type { NotificationPushService, PushOutcome } from './notification-push.service';
import { NotificationPushWorker } from './notification-push.worker';

vi.mock('bullmq', () => ({ Worker: vi.fn() }));
vi.mock('../../common/queue/queue.constants', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../common/queue/queue.constants')>(),
  queueConnection: vi.fn(),
}));

function setup() {
  const redis = Object.assign(new EventEmitter(), { disconnect: vi.fn() });
  const queue = Object.assign(new EventEmitter(), { close: vi.fn<() => Promise<void>>().mockResolvedValue(undefined) });
  vi.mocked(queueConnection).mockReturnValue(redis as unknown as ReturnType<typeof queueConnection>);
  vi.mocked(Worker).mockImplementation(function () { return queue as unknown as Worker; });
  const deliver = vi.fn<NotificationPushService['deliver']>().mockResolvedValue('sent');
  const deliverCode = vi.fn<AuthCodePushService['deliver']>().mockResolvedValue('sent');
  const worker = new NotificationPushWorker(
    { deliver } as unknown as NotificationPushService,
    { deliver: deliverCode } as unknown as AuthCodePushService,
  );
  return { redis, queue, deliver, deliverCode, worker };
}

describe('NotificationPushWorker', () => {
  const url = 'redis://127.0.0.1:6380';

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('REDIS_URL', url);
    vi.stubEnv('DATABASE_URL', 'postgres://localhost/push_test');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('routes an auth code job to the code service and a notification job to the notification service', async () => {
    const { worker, deliver, deliverCode } = setup();

    await worker.handle({ authCodeRequestId: '77' });
    await worker.handle({ notificationId: '78' });

    expect(deliverCode).toHaveBeenCalledWith(77n);
    expect(deliver).toHaveBeenCalledWith(78n);
    expect(deliverCode).toHaveBeenCalledTimes(1);
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it('leaves the queue disabled when Redis is unavailable in configuration', async () => {
    vi.stubEnv('REDIS_URL', undefined);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { worker } = setup();
    worker.onApplicationBootstrap();
    await worker.onApplicationShutdown();

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('notification-push queue is not started'));
    expect(queueConnection).not.toHaveBeenCalled();
  });

  it('runs a queued notification using its exact bigint ID and closes the queue once', async () => {
    const { worker, deliver, queue, redis } = setup();
    worker.onApplicationBootstrap();

    expect(queueConnection).toHaveBeenCalledWith(url, 'worker');
    expect(Worker).toHaveBeenCalledWith('notification-push', expect.any(Function), {
      connection: redis, prefix: 'bq-push_test', concurrency: 4,
    });
    const processJob = vi.mocked(Worker).mock.calls[0][1] as Processor<NotificationPushJob, PushOutcome>;
    const job = { data: { notificationId: '9007199254740993' } } as Parameters<typeof processJob>[0];
    await expect(processJob(job, undefined)).resolves.toBe('sent');
    expect(deliver).toHaveBeenCalledWith(9007199254740993n);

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
    queue.emit('failed', { id: 'push-17' }, new Error('delivery failed'));
    queue.emit('failed', undefined, new Error('malformed job'));
    await worker.onApplicationShutdown();

    expect(warn.mock.calls.flat()).toEqual([
      'notification-push queue Redis: Redis disconnected',
      'notification-push queue: worker unavailable',
      'notification-push job push-17 failed: delivery failed',
      'notification-push job ? failed: malformed job',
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
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('did not finish in 10000 ms'));
  });
});
