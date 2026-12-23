import { Inject, Injectable, Logger } from '@nestjs/common';
import type { RedisClientType } from 'redis';
import { lockPrefix } from '../lock/lock-key';
import { REDIS_CLIENT } from '../redis/redis.module';
import { hitFixedWindow, type RateLimitHit, type WindowState } from './fixed-window';
import { errorMessage } from '../errors/describe-error';

const INCR_WITH_TTL = `
local count = redis.call('incr', KEYS[1])
if count == 1 then
  redis.call('expire', KEYS[1], ARGV[1])
end
return { count, redis.call('ttl', KEYS[1]) }`;

@Injectable()
export class RateLimiterService {
  private readonly logger = new Logger(RateLimiterService.name);
  private readonly local: WindowState = new Map();
  private warnedLocal = false;
  private readonly prefix = `rl:${lockPrefix().replace(/^lock:?/, '') || 'default'}`;

  constructor(@Inject(REDIS_CLIENT) private readonly client: RedisClientType | null) {}

  async hit(key: string, limit: number, windowSeconds: number): Promise<RateLimitHit> {
    const client = this.client;
    if (client?.isReady) {
      try {
        const reply = await client.eval(INCR_WITH_TTL, {
          keys: [`${this.prefix}:${key}`],
          arguments: [String(windowSeconds)],
        });
        if (!Array.isArray(reply)) throw new Error('unexpected reply to the counter script');
        const count = Number(reply[0]);
        const ttl = Number(reply[1]);
        return { allowed: count <= limit, count, retryAfterSeconds: ttl > 0 ? ttl : windowSeconds };
      } catch (error) {
        this.logger.warn(
          `Counting rate limit in Redis failed, so the request is allowed: ${errorMessage(error)}`,
        );
        return { allowed: true, count: 0, retryAfterSeconds: 0 };
      }
    }

    if (!this.warnedLocal) {
      this.warnedLocal = true;
      this.logger.warn('No Redis, so rate limits are counted in memory per instance');
    }
    return hitFixedWindow(this.local, key, limit, windowSeconds * 1000, Date.now());
  }
}
