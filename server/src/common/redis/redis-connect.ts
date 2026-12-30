import type { Logger } from '@nestjs/common';
import { createClient, type RedisClientType } from 'redis';
import { redactUrl } from '../config/redact-url';

export type OptionalRedisLog = {
  label: string;
  connected: string;
  fallback: string;
  recovered: string;
};

export async function openOptionalRedis(
  logger: Logger,
  log: OptionalRedisLog,
): Promise<RedisClientType | null> {
  const url = redisUrl();
  if (!url) return null;

  const client = createClient({ url }) as RedisClientType;
  let warned = false;
  client.on('error', (error: Error) => {
    if (warned) return;
    warned = true;
    logger.warn(`Redis connection (${log.label}) problem: ${error.message}`);
  });

  if (await connectWithDeadline(client)) {
    logger.log(log.connected);
    return client;
  }
  logger.error(`Cannot connect to Redis (${log.label}) yet (${redactUrl(url)}), so ${log.fallback}`);
  client.once('ready', () => logger.log(log.recovered));
  return client;
}

export function redisConnectTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number((env.REDIS_CONNECT_TIMEOUT_MS ?? '').trim());
  return Number.isInteger(raw) && raw >= 500 && raw <= 60_000 ? raw : 5_000;
}

export async function connectWithDeadline(
  client: RedisClientType,
  timeoutMs = redisConnectTimeoutMs(),
): Promise<boolean> {
  const attempt = client.connect().then(
    () => true,
    () => false,
  );
  const deadline = new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    timer.unref();
  });
  return Promise.race([attempt, deadline]);
}

function destroyQuietly(client: RedisClientType): void {
  try {
    const destroy: unknown = Reflect.get(client, 'destroy');
    if (typeof destroy === 'function') Reflect.apply(destroy, client, []);
  } catch {
    return;
  }
}

export async function closeRedis(client: RedisClientType): Promise<void> {
  if (client.isReady) {
    const quitDeadline = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 2_000);
      timer.unref();
    });
    await Promise.race([client.quit().then(() => undefined), quitDeadline]).catch(() => undefined);
  }
  if (!client.isOpen) return;

  destroyQuietly(client);
  if (!client.isOpen) return;
  await client.disconnect().catch(() => undefined);
}

export function redisUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const url = (env.REDIS_URL ?? '').trim();
  return url || null;
}
