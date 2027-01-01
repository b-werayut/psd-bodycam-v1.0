import type { CookieOptions } from 'express';
import { webRefreshTtlHours } from '../config/refresh-ttl';

const SAME_SITE = ['lax', 'none', 'strict'] as const;

export function webCookieOptions(env: NodeJS.ProcessEnv, path: string): CookieOptions {
  const raw = (env.COOKIE_SAMESITE ?? '').trim().toLowerCase();
  const sameSite = SAME_SITE.find((value) => value === raw) ?? 'lax';
  return {
    httpOnly: true,
    secure: sameSite === 'none' ? true : env.COOKIE_SECURE === 'true',
    sameSite,
    path,
    maxAge: webRefreshTtlHours(env) * 3600 * 1000,
  };
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0 || part.slice(0, eq).trim() !== name) continue;
    const value = part.slice(eq + 1).trim();
    if (!value) return undefined;
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return undefined;
}
