import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RedisClientType } from 'redis';
import { RedisLockService } from './redis-lock.service';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('RedisLockService without Redis (fail-safe)', () => {
  it('withLock returns null and never runs the job when there is no client', async () => {
    const lock = new RedisLockService(null);
    let ran = false;
    expect(await lock.withLock('k', 5, async () => { ran = true; return 1; })).toBeNull();
    expect(ran).toBe(false);
  });

  it('withLock returns null when the client exists but is not ready', async () => {
    const lock = new RedisLockService({ isReady: false } as unknown as RedisClientType);
    let ran = false;
    expect(await lock.withLock('k', 5, async () => { ran = true; return 1; })).toBeNull();
    expect(ran).toBe(false);
  });

  it('acquireLease returns null without Redis', async () => {
    expect(await new RedisLockService(null).acquireLease('k', 5)).toBeNull();
  });
});

describe('RedisLockService lease recovery', () => {
  function readyLock() {
    const evaluate = vi.fn().mockResolvedValue(1);
    const client = { isReady: true, set: vi.fn().mockResolvedValue('OK'), eval: evaluate };
    return { lock: new RedisLockService(client as unknown as RedisClientType), evaluate };
  }

  it('signals when ownership is lost and stops renewing or releasing another holder’s lease', async () => {
    vi.useFakeTimers();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { lock, evaluate } = readyLock();
    evaluate.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    const onLost = vi.fn();
    const lease = await lock.acquireLease('task', 6, onLost);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(lease?.held).toBe(true);
    expect(onLost).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(lease?.held).toBe(false);
    expect(onLost).toHaveBeenCalledOnce();

    await lease?.release();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(evaluate).toHaveBeenCalledTimes(2);
  });

  it.each([new Error('connection dropped'), 'connection dropped'])('keeps the lease through a transient renewal failure and logs a failed release', async (failure) => {
    vi.useFakeTimers();
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { lock, evaluate } = readyLock();
    evaluate.mockRejectedValueOnce(failure).mockResolvedValueOnce(1).mockRejectedValueOnce(failure);
    const lease = await lock.acquireLease('task', 6);

    await vi.advanceTimersByTimeAsync(4_000);
    expect(lease?.held).toBe(true);
    expect(evaluate).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith("Failed to renew lock 'task': connection dropped");

    await lease?.release();
    expect(lease?.held).toBe(false);
    expect(warn).toHaveBeenCalledWith("Failed to release lock 'task' (it will expire on its own in 6 s): connection dropped");
  });
});
