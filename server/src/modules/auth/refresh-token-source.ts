import type { IncomingHttpHeaders } from 'node:http';
import { readRefreshCookie } from './refresh-cookie';
import { isRecord } from '../../common/validation/record';

export const REFRESH_TOKEN_HEADER = 'x-refresh-token';

export type RefreshTokenSource = { raw: string; mode: 'body' | 'cookie' };

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);

export function readRefreshToken(req: { headers: IncomingHttpHeaders; body?: unknown }): RefreshTokenSource | null {
  const header = text(req.headers[REFRESH_TOKEN_HEADER]);
  if (header) return { raw: header, mode: 'body' };
  const body = text(isRecord(req.body) ? req.body.refreshToken : null);
  if (body) return { raw: body, mode: 'body' };
  const cookie = readRefreshCookie(req.headers.cookie);
  return cookie ? { raw: cookie, mode: 'cookie' } : null;
}
