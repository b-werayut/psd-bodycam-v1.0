import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import { createClient } from 'redis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lockKey } from './lock-key';
import { LockModule } from './lock.module';
import { RedisLockService } from './redis-lock.service';
import { RedisModule } from '../redis/redis.module';
import { Module } from '@nestjs/common';

@Module({ imports: [RedisModule, LockModule] })
class LockTestModule {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('RedisLockService with Redis', () => {
  let app: INestApplicationContext;
  let lock: RedisLockService;

  beforeAll(async () => {
    app = await NestFactory.createApplicationContext(LockTestModule, { logger: false });
    lock = app.get(RedisLockService);
  });
  afterAll(async () => {
    await app.close();
  });

  it('runs the job and returns its result', async () => {
    expect(await lock.withLock(`t:${randomUUID()}`, 5, async () => 'ok')).toBe('ok');
  });

  it('two concurrent withLock on one key run the job once', async () => {
    const key = `t:${randomUUID()}`;
    const runs: number[] = [];
    await Promise.all([
      lock.withLock(key, 5, async () => { runs.push(1); await sleep(200); }),
      lock.withLock(key, 5, async () => { runs.push(2); }),
    ]);
    expect(runs).toHaveLength(1);
  });

  it('releases the lock after the job, so the next call runs', async () => {
    const key = `t:${randomUUID()}`;
    await lock.withLock(key, 5, async () => 1);
    expect(await lock.withLock(key, 5, async () => 2)).toBe(2);
  });

  it('closing the process in the middle of a job lets the job finish and leaves no lock behind', async () => {
    const key = `t:${randomUUID()}`;
    const closingApp = await NestFactory.createApplicationContext(LockTestModule, { logger: false });
    const done: string[] = [];
    let started = () => undefined as void;
    const running = new Promise<void>((resolve) => (started = resolve));
    const job = closingApp.get(RedisLockService).withLock(key, 300, async () => {
      started();
      await sleep(300);
      done.push('job');
    });
    await running;
    await closingApp.close();
    done.push('closed');
    await job;
    expect(done).toEqual(['job', 'closed']);

    const redis = createClient({ url: process.env.REDIS_URL });
    await redis.connect();
    try {
      expect(await redis.ttl(lockKey(key))).toBe(-2);
    } finally {
      await redis.quit();
    }
  });

  it('a lease blocks others until released', async () => {
    const key = `t:${randomUUID()}`;
    const lease = await lock.acquireLease(key, 5);
    expect(lease?.held).toBe(true);
    expect(await lock.acquireLease(key, 5)).toBeNull();
    await lease?.release();
    const again = await lock.acquireLease(key, 5);
    expect(again?.held).toBe(true);
    await again?.release();
  });
});
