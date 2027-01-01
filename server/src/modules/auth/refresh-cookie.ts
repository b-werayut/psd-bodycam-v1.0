import type { CookieOptions } from 'express';
import { readCookie, webCookieOptions } from '../../common/http/web-cookie';

export const REFRESH_COOKIE = 'refresh_token';
export const REFRESH_COOKIE_PATH = '/api/auth';

export function refreshCookieOptions(env: NodeJS.ProcessEnv): CookieOptions {
  return webCookieOptions(env, REFRESH_COOKIE_PATH);
}

export function readRefreshCookie(header: string | undefined): string | undefined {
  return readCookie(header, REFRESH_COOKIE);
}
