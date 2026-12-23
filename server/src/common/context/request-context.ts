import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { AuthUserLike } from '../auth/auth-user';
import type { UserId } from '../../db/ids';

export interface RequestContext {
  correlationId: string;
  userId?: UserId;
  user?: AuthUserLike;
  ip?: string;
  userAgent?: string;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();

export const getContext = (): RequestContext | undefined => requestContext.getStore();

export const getUserId = (): UserId | undefined => requestContext.getStore()?.userId;

export const getCurrentUser = (): AuthUserLike | undefined => requestContext.getStore()?.user;

export const getCorrelationId = (): string | undefined => requestContext.getStore()?.correlationId;

export function correlationIdOf(res: { getHeader?: (name: string) => unknown }): string {
  const id = getCorrelationId() ?? res.getHeader?.('X-Correlation-Id');
  return typeof id === 'string' ? id : 'unknown';
}

const VALID_CORRELATION_ID = /^[A-Za-z0-9-]{8,64}$/;

export function resolveCorrelationId(req: {
  headers: Record<string, string | string[] | undefined>;
  id?: unknown;
}): string {
  if (typeof req.id === 'string' && req.id) return req.id;
  const incoming = req.headers['x-correlation-id'];
  const candidate = Array.isArray(incoming) ? incoming[0] : incoming;
  return candidate && VALID_CORRELATION_ID.test(candidate) ? candidate : randomUUID();
}
