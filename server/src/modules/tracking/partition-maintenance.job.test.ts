import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RedisLockService } from '../../common/lock/redis-lock.service';
import { PARTITION_MAINTENANCE_INTERVAL_MS, PartitionMaintenanceJob } from './partition-maintenance.job';

function setup() {
  const withLock = vi.fn<RedisLockService['withLock']>().mockResolvedValue(null);
  const job = new PartitionMaintenanceJob({} as never, { withLock } as unknown as RedisLockService);
  return { job, withLock };
}

describe('PartitionMaintenanceJob scheduling', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([new Error('lock unavailable'), 'lock unavailable'])('retries a failed lock acquisition on the next scheduled day', async (failure) => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { job, withLock } = setup();
    withLock.mockRejectedValueOnce(failure);
    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(PARTITION_MAINTENANCE_INTERVAL_MS - 1);
    expect(error).toHaveBeenCalledWith('PartitionMaintenance failed: lock unavailable');
    expect(withLock).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(1);
    expect(withLock).toHaveBeenCalledTimes(2);
    job.onApplicationShutdown();
    await vi.advanceTimersByTimeAsync(PARTITION_MAINTENANCE_INTERVAL_MS);
    expect(withLock).toHaveBeenCalledTimes(2);
  });

  it('does not schedule another run if it is stopped during bootstrap', async () => {
    const { job, withLock } = setup();
    let finish!: (result: null) => void;
    withLock.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    job.onApplicationBootstrap();
    job.onApplicationShutdown();
    finish(null);
    await vi.advanceTimersByTimeAsync(PARTITION_MAINTENANCE_INTERVAL_MS);
    expect(withLock).toHaveBeenCalledOnce();
  });
});
