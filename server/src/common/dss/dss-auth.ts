import { SignJWT } from 'jose';
import { describeDssFetchFailure, dssEndpointLabel } from './dss-fetch-error';

const TOKEN_AUDIENCE = 'psd-bwc-dss-services';
const TOKEN_ISSUER = 'bwc-nest';
const TOKEN_LIFETIME_SECONDS = 60;

export async function dssAuthorizationHeader(apiKey: string, nowMs: number = Date.now()): Promise<string> {
  const now = Math.floor(nowMs / 1000);
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(TOKEN_ISSUER)
    .setAudience(TOKEN_AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + TOKEN_LIFETIME_SECONDS)
    .sign(new TextEncoder().encode(apiKey));
  return `Bearer ${token}`;
}

type DssResponse = { ok: boolean; status: number; text: string };

async function fetchText(url: string, init: RequestInit): Promise<DssResponse> {
  const res = await fetch(url, init);
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

function dssRequestFailure(url: string, error: unknown, aborted: boolean, timeoutMs: number): Error {
  if (aborted || (error instanceof Error && error.name === 'AbortError')) {
    return new Error(`DSS at ${dssEndpointLabel(url)} did not respond within ${timeoutMs} ms`);
  }
  const failure = new Error(describeDssFetchFailure(url, error));
  Object.assign(failure, { cause: error });
  return failure;
}

export async function dssRequest(url: string, init: RequestInit, timeoutMs: number): Promise<DssResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchText(url, { ...init, signal: controller.signal }).catch((error: unknown) => {
      throw dssRequestFailure(url, error, controller.signal.aborted, timeoutMs);
    });
  } finally {
    clearTimeout(timer);
  }
}
