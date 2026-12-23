import { Logger } from '@nestjs/common';
import type { RedisClientType } from 'redis';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RateLimiterService } from './rate-limiter.service';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('RateLimiterService', () => {
  it('returns the configured window if Redis reports that a counter lacks a TTL', async () => {
    vi.stubEnv('DATABASE_URL', undefined);
    vi.stubEnv('LOCK_PREFIX', undefined);
    const evaluate = vi.fn().mockResolvedValue([4, -1]);
    const service = new RateLimiterService({ isReady: true, eval: evaluate } as unknown as RedisClientType);

    await expect(service.hit('login', 3, 60)).resolves.toEqual({ allowed: false, count: 4, retryAfterSeconds: 60 });
    expect(evaluate).toHaveBeenCalledWith(expect.any(String), { keys: ['rl:default:login'], arguments: ['60'] });
  });

  it('names counters after the database so environments sharing one Redis keep separate counts', async () => {
    vi.stubEnv('LOCK_PREFIX', undefined);
    vi.stubEnv('DATABASE_URL', 'postgres://user@localhost:5432/bwc_uat');
    const evaluate = vi.fn().mockResolvedValue([1, 60]);
    const service = new RateLimiterService({ isReady: true, eval: evaluate } as unknown as RedisClientType);

    await expect(service.hit('login', 3, 60)).resolves.toEqual({ allowed: true, count: 1, retryAfterSeconds: 60 });
    expect(evaluate).toHaveBeenCalledWith(expect.any(String), { keys: ['rl:bwc_uat:login'], arguments: ['60'] });
  });

  it.each([new Error('Redis unavailable'), 'Redis unavailable'])('allows the request after a Redis command failure', async (failure) => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const evaluate = vi.fn().mockRejectedValue(failure);
    const service = new RateLimiterService({ isReady: true, eval: evaluate } as unknown as RedisClientType);

    await expect(service.hit('login', 3, 60)).resolves.toEqual({ allowed: true, count: 0, retryAfterSeconds: 0 });
    expect(warn).toHaveBeenCalledWith('Counting rate limit in Redis failed, so the request is allowed: Redis unavailable');
  });
});

it('allows the request when Redis answers the counter script with something else than a list', async () => {
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  const evaluate = vi.fn().mockResolvedValue('OK');
  const service = new RateLimiterService({ isReady: true, eval: evaluate } as unknown as RedisClientType);

  await expect(service.hit('login', 3, 60)).resolves.toEqual({ allowed: true, count: 0, retryAfterSeconds: 0 });
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('unexpected reply to the counter script'));
});
