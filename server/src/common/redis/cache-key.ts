import type { DeviceId } from '../../db/ids';

type Env = Record<string, string | undefined>;

export function databaseName(env: Env): string | null {
  const url = env.DATABASE_URL?.trim();
  if (!url) return null;
  try {
    return new URL(url).pathname.replace(/^\//, '') || null;
  } catch {
    return null;
  }
}

function cachePrefix(env: Env): string {
  const database = databaseName(env);
  return database ? `cache:${database}` : 'cache';
}

export function cacheKey(key: string, env: Env = process.env): string {
  return `${cachePrefix(env)}:${key}`;
}

export function deviceStatusCacheKey(deviceId: DeviceId | string, env: Env = process.env): string {
  return cacheKey(`device-status:${deviceId}`, env);
}
