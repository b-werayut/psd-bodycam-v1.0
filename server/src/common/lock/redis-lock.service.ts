import { Inject, Injectable, Logger, type BeforeApplicationShutdown } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { RedisClientType } from 'redis';
import { REDIS_CLIENT } from '../redis/redis.module';
import { withinTime } from '../time-limit';
import { lockKey } from './lock-key';
import { errorMessage } from '../errors/describe-error';

const TOKEN_BYTES = 16;
const SHUTDOWN_WAIT_MS = 10_000;

const RELEASE_SCRIPT = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
end
return 0`;

const RENEW_SCRIPT = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('expire', KEYS[1], ARGV[2])
end
return 0`;

export type LockLease = {
  readonly held: boolean;
  release(): Promise<void>;
};

type HeldLock = { key: string; release(): Promise<void> };

@Injectable()
export class RedisLockService implements BeforeApplicationShutdown {
  private readonly logger = new Logger(RedisLockService.name);
  private readonly running = new Set<Promise<unknown>>();
  private readonly held = new Map<string, HeldLock>();
  private closing = false;
  private warnedNoRedis = false;

  constructor(@Inject(REDIS_CLIENT) private readonly client: RedisClientType | null) {}

  isAvailable(): boolean {
    return this.client?.isReady === true;
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.closing = true;
    const allEnded = Promise.allSettled(this.running);
    const inTime = await withinTime(SHUTDOWN_WAIT_MS, allEnded).then(() => true, () => false);
    if (inTime) return;
    for (const [token, { key }] of [...this.held]) {
      this.logger.warn(`Job '${key}' did not finish in ${SHUTDOWN_WAIT_MS} ms, so its lock is released without it`);
      await this.letGo(token);
    }
  }

  async withLock<T>(key: string, ttlSeconds: number, run: () => Promise<T>): Promise<T | null> {
    const work = this.runLocked(key, ttlSeconds, run);
    this.running.add(work);
    try {
      return await work;
    } finally {
      this.running.delete(work);
    }
  }

  private async runLocked<T>(key: string, ttlSeconds: number, run: () => Promise<T>): Promise<T | null> {
    const client = this.readyClient(key);
    if (!client || this.closing) return null;

    const fullKey = lockKey(key);
    const token = randomBytes(TOKEN_BYTES).toString('hex');
    if ((await client.set(fullKey, token, { NX: true, EX: ttlSeconds })) !== 'OK') {
      this.logger.debug(`Skipping job '${key}' because another instance holds the lock`);
      return null;
    }

    this.held.set(token, { key, release: () => this.release(client, fullKey, token, key, ttlSeconds) });
    try {
      return this.closing ? null : await run();
    } finally {
      await this.letGo(token);
    }
  }

  private async letGo(token: string): Promise<void> {
    const lock = this.held.get(token);
    this.held.delete(token);
    await lock?.release();
  }

  async acquireLease(key: string, ttlSeconds: number, onLost?: () => void): Promise<LockLease | null> {
    const client = this.readyClient(key);
    if (!client) return null;

    const fullKey = lockKey(key);
    const token = randomBytes(TOKEN_BYTES).toString('hex');
    if ((await client.set(fullKey, token, { NX: true, EX: ttlSeconds })) !== 'OK') {
      this.logger.log(`Skipping job '${key}' because another instance holds the lock`);
      return null;
    }

    const state = { held: true };
    const timer = setInterval(
      () => {
        void (async () => {
          if (!state.held) return;
          try {
            const extended = await client.eval(RENEW_SCRIPT, {
              keys: [fullKey],
              arguments: [token, String(ttlSeconds)],
            });
            if (extended === 1) return;
            state.held = false;
            clearInterval(timer);
            this.logger.warn(`Lost lock '${key}' to another instance, stopping work`);
            onLost?.();
          } catch (error) {
            this.logger.warn(`Failed to renew lock '${key}': ${errorMessage(error)}`);
          }
        })();
      },
      Math.max(1, Math.floor(ttlSeconds / 3)) * 1000,
    );
    timer.unref();

    return {
      get held() {
        return state.held;
      },
      release: async () => {
        clearInterval(timer);
        if (!state.held) return;
        state.held = false;
        await this.release(client, fullKey, token, key, ttlSeconds);
      },
    };
  }

  private readyClient(key: string): RedisClientType | null {
    if (this.client?.isReady) return this.client;
    if (!this.warnedNoRedis) {
      this.warnedNoRedis = true;
      this.logger.warn(`No Redis for locks, so jobs that need a lock, such as '${key}', are skipped until Redis connects`);
    }
    return null;
  }

  private async release(
    client: RedisClientType,
    fullKey: string,
    token: string,
    key: string,
    ttlSeconds: number,
  ): Promise<void> {
    try {
      await client.eval(RELEASE_SCRIPT, { keys: [fullKey], arguments: [token] });
    } catch (error) {
      this.logger.warn(`Failed to release lock '${key}', it expires in ${ttlSeconds} s: ${errorMessage(error)}`);
    }
  }
}
