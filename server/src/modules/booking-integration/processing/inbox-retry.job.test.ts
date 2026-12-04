import { Logger } from '@nestjs/common';
import type { RedisClientType } from 'redis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RedisLockService } from '../../../common/lock/redis-lock.service';
import type { DrizzleDB } from '../../../db/db.types';
import type { BookingInboxProcessor } from './booking-inbox.processor';
import { INBOX_RETRY_INTERVAL_MS, InboxRetryJob } from './inbox-retry.job';

function setup(redisReady: boolean) {
  const limit = vi.fn().mockResolvedValue([{ id: 2n }, { id: 3n }]);
  const db = { select: () => ({ from: () => ({ where: () => ({ orderBy: () => ({ limit }) }) }) }) };
  const process = vi.fn().mockResolvedValue(undefined);
  const withLock = vi.fn<RedisLockService['withLock']>().mockResolvedValue(null);
  const redis = { isReady: redisReady } as RedisClientType;
  const job = new InboxRetryJob(db as unknown as DrizzleDB, { process } as unknown as BookingInboxProcessor,
    { withLock } as unknown as RedisLockService, redis);
  return { job, process, withLock };
}

describe('InboxRetryJob scheduling', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('respects a lock held by another worker and retries at the next interval', async () => {
    const { job, process, withLock } = setup(true);
    const runLocked: RedisLockService['withLock'] = async (_key, _ttl, run) => run();
    withLock.mockResolvedValueOnce(null).mockImplementation(runLocked);
    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(withLock).toHaveBeenCalledWith('booking:inbox-retry', 300, expect.any(Function));
    expect(process).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(INBOX_RETRY_INTERVAL_MS);
    expect(process.mock.calls.map(([id]) => id)).toEqual([2n, 3n]);
    await job.onApplicationShutdown();
  });

  it('recovers after the sweep itself fails to acquire its lock', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { job, withLock } = setup(true);
    withLock.mockRejectedValueOnce(new Error('Redis unavailable'));
    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Inbox retry sweep failed (will retry next round)'));

    await vi.advanceTimersByTimeAsync(INBOX_RETRY_INTERVAL_MS);
    expect(withLock).toHaveBeenCalledTimes(2);
    await job.onApplicationShutdown();
  });

  it('starts without Redis and drains only the current item during shutdown', async () => {
    const { job, process, withLock } = setup(false);
    let finish!: () => void;
    process.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(process).toHaveBeenCalledWith(2n, expect.any(Date));

    const completed = vi.fn();
    const shutdown = job.beforeApplicationShutdown().then(completed);
    await vi.advanceTimersByTimeAsync(INBOX_RETRY_INTERVAL_MS);
    expect(completed).not.toHaveBeenCalled();
    finish();
    await shutdown;
    await vi.advanceTimersByTimeAsync(INBOX_RETRY_INTERVAL_MS);
    expect(process).toHaveBeenCalledOnce();
    expect(withLock).not.toHaveBeenCalled();
  });
});
