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

const lockOn = (client: object) => new RedisLockService({ isReady: true, ...client } as unknown as RedisClientType);

it('a job that outlives its lock gives back its own lock, not the one a later job took', async () => {
  const set = vi.fn().mockResolvedValue('OK');
  const evaluate = vi.fn().mockResolvedValue(1);
  const lock = lockOn({ set, eval: evaluate });
  const finish: (() => void)[] = [];
  const start = () => lock.withLock('gps:poll', 300, () => new Promise<void>((resolve) => finish.push(resolve)));
  const first = start();
  const second = start();
  await vi.waitFor(() => expect(finish).toHaveLength(2));
  const [firstToken, secondToken] = set.mock.calls.map(([, token]) => token as string);

  finish[0]();
  await first;
  expect(evaluate.mock.calls.map(([, options]) => options.arguments)).toEqual([[firstToken]]);
  finish[1]();
  await second;
  expect(evaluate.mock.calls.map(([, options]) => options.arguments)).toEqual([[firstToken], [secondToken]]);
});

describe('RedisLockService at shutdown', () => {

  it('waits for the job that holds a lock and for the lock to be released, and starts no new job', async () => {
    let finishRelease = () => undefined as void;
    const evaluate = vi.fn(() => new Promise((resolve) => (finishRelease = () => resolve(1))));
    const set = vi.fn().mockResolvedValue('OK');
    const lock = lockOn({ set, eval: evaluate });
    let finishJob = () => undefined as void;
    const job = lock.withLock('gps:poll', 300, () => new Promise<string>((resolve) => (finishJob = () => resolve('done'))));
    await vi.waitFor(() => expect(set).toHaveBeenCalledOnce());

    const closed = vi.fn();
    const closing = lock.beforeApplicationShutdown().then(closed);
    expect(await lock.withLock('session:sweep', 120, async () => 'late')).toBeNull();
    finishJob();
    await vi.waitFor(() => expect(evaluate).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(closed).not.toHaveBeenCalled();

    finishRelease();
    await closing;
    expect(await job).toBe('done');
    expect(set).toHaveBeenCalledOnce();
  });

  it('does not run a job whose lock arrives after the shutdown began, and gives that lock back', async () => {
    let answerSet = () => undefined as void;
    const set = vi.fn(() => new Promise((resolve) => (answerSet = () => resolve('OK'))));
    const evaluate = vi.fn().mockResolvedValue(1);
    const lock = lockOn({ set, eval: evaluate });
    const run = vi.fn();
    const job = lock.withLock('device:sync', 600, run);
    const closing = lock.beforeApplicationShutdown();
    answerSet();
    expect(await job).toBeNull();
    await closing;
    expect(run).not.toHaveBeenCalled();
    expect(evaluate).toHaveBeenCalledOnce();
  });

  it('stops waiting after 10 s and releases the lock, once, so the next process is not held up', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const evaluate = vi.fn().mockResolvedValue(1);
    const lock = lockOn({ set: vi.fn().mockResolvedValue('OK'), eval: evaluate });
    let failJob = () => undefined as void;
    const job = lock.withLock('gps:poll', 300, () => new Promise((_, reject) => (failJob = () => reject(new Error('DSS timeout')))));
    const failed = expect(job).rejects.toThrow('DSS timeout');
    await vi.advanceTimersByTimeAsync(0);

    const closing = lock.beforeApplicationShutdown();
    await vi.advanceTimersByTimeAsync(9_999);
    expect(evaluate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await closing;
    expect(evaluate).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith("Job 'gps:poll' did not finish in 10000 ms, so its lock is released without it");

    failJob();
    await failed;
    expect(evaluate).toHaveBeenCalledOnce();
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
    expect(warn).toHaveBeenCalledWith("Failed to release lock 'task', it expires in 6 s: connection dropped");
  });
});
