import { createHash } from 'node:crypto';
import { openUrl, sealUrl } from '../../streaming/url-seal';
import { isRecord } from '../../../common/validation/record';
import type { UserId } from '../../../db/ids';

export const BINDING_TICKET_TTL_MS = 600_000;

const KIND = 'device-binding';

export type BindingPurpose = 'login' | 'activation';

export type MobilePlatform = 1 | 2;

export type BindingTicket = {
  userId: UserId;
  installationId: string;
  platform: MobilePlatform;
  deviceName: string | null;
  purpose: BindingPurpose;
  stamp: string;
  ssoVersion?: number | null;
};

export type Credentials = { passwordHash: string | null; pinHash: string | null; azureObjectId: string | null };

export function credentialStamp(credentials: Credentials): string {
  return createHash('sha256')
    .update(JSON.stringify([credentials.passwordHash, credentials.pinHash, credentials.azureObjectId]))
    .digest('base64url');
}

type Body = { k: typeof KIND; u: string; i: string; p: MobilePlatform; n: string | null; r: BindingPurpose; s: string; x: number; v?: number | null };

export function sealBindingTicket(payload: BindingTicket, key: Buffer, now: Date = new Date()): string {
  const body: Body = {
    k: KIND,
    u: payload.userId.toString(),
    i: payload.installationId,
    p: payload.platform,
    n: payload.deviceName,
    r: payload.purpose,
    s: payload.stamp,
    x: now.getTime() + BINDING_TICKET_TTL_MS,
    ...(payload.ssoVersion !== undefined ? { v: payload.ssoVersion } : {}),
  };
  return sealUrl(JSON.stringify(body), key, KIND);
}

function isBody(b: unknown): b is Body {
  if (!isRecord(b)) return false;
  return (
    b.k === KIND &&
    typeof b.u === 'string' &&
    /^\d+$/.test(b.u) &&
    typeof b.i === 'string' &&
    (b.p === 1 || b.p === 2) &&
    (b.n === null || typeof b.n === 'string') &&
    (b.r === 'login' || b.r === 'activation') &&
    typeof b.s === 'string' &&
    (b.v === undefined || b.v === null || (typeof b.v === 'number' && Number.isInteger(b.v) && b.v >= 0)) &&
    typeof b.x === 'number'
  );
}

export function openBindingTicket(ticket: string, key: Buffer, now: Date = new Date()): BindingTicket | null {
  let body: unknown;
  try {
    body = JSON.parse(openUrl(ticket, key, KIND));
  } catch {
    return null;
  }
  if (!isBody(body) || body.x < now.getTime()) return null;
  return {
    userId: BigInt(body.u),
    installationId: body.i,
    platform: body.p,
    deviceName: body.n,
    purpose: body.r,
    stamp: body.s,
    ...(body.v !== undefined ? { ssoVersion: body.v } : {}),
  };
}
