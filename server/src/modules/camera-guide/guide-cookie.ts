import type { CookieOptions } from 'express';
import { readCookie, webCookieOptions } from '../../common/http/web-cookie';

export const GUIDE_COOKIE = 'camera_guide';
export const GUIDE_PATH = '/nwl-mpt230/';

export function guideCookieOptions(env: NodeJS.ProcessEnv): CookieOptions {
  return webCookieOptions(env, GUIDE_PATH);
}

export function readGuideCookie(header: string | undefined): string | undefined {
  return readCookie(header, GUIDE_COOKIE);
}
