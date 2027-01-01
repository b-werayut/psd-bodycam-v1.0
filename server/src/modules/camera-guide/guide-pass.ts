import type { AuthUser } from '../../common/auth/auth-user';
import { isBigIntId } from '../../common/pipes/bigint-id';
import { isRecord } from '../../common/validation/record';
import type { UserDeviceId, UserId } from '../../db/ids';
import { openUrl, sealUrl } from '../streaming/url-seal';

const KIND = { cookie: 'camera-guide-cookie', ticket: 'camera-guide-ticket' } as const;

export type GuidePassUse = keyof typeof KIND;

export type GuidePass = { userId: UserId; device: { id: UserDeviceId; sessionVersion: number } | null };

type Body = { u: string; x: number } & ({ d: null; v: null } | { d: string; v: number });

export function guidePassOf(user: Pick<AuthUser, 'id' | 'userDeviceId' | 'userDeviceSessionVersion'>): GuidePass {
  return {
    userId: user.id,
    device: user.userDeviceId ? { id: user.userDeviceId, sessionVersion: user.userDeviceSessionVersion ?? 0 } : null,
  };
}

export function sealGuidePass(use: GuidePassUse, pass: GuidePass, ttlMs: number, key: Buffer, now: Date = new Date()): string {
  const holder = pass.device
    ? { d: pass.device.id.toString(), v: pass.device.sessionVersion }
    : { d: null, v: null };
  const body: Body = { u: pass.userId.toString(), x: now.getTime() + ttlMs, ...holder };
  return sealUrl(JSON.stringify(body), key, KIND[use]);
}

function isBody(value: unknown): value is Body {
  if (!isRecord(value) || !isBigIntId(value.u) || typeof value.x !== 'number') return false;
  return value.d === null || (isBigIntId(value.d) && typeof value.v === 'number');
}

export function openGuidePass(use: GuidePassUse, sealed: string, key: Buffer, now: Date = new Date()): GuidePass | null {
  let body: unknown;
  try {
    body = JSON.parse(openUrl(sealed, key, KIND[use]));
  } catch {
    return null;
  }
  if (!isBody(body) || body.x < now.getTime()) return null;
  return {
    userId: BigInt(body.u),
    device: body.d === null ? null : { id: BigInt(body.d), sessionVersion: body.v },
  };
}
