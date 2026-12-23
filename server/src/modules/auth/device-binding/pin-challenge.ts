import { createHash, randomBytes } from 'node:crypto';
import { openUrl, sealUrl } from '../../streaming/url-seal';
import { isRecord } from '../../../common/validation/record';
import type { UserDeviceId } from '../../../db/ids';

export const PIN_CHALLENGE_TTL_MS = 60_000;

const KIND = 'pin-challenge';
const NONCE_BYTES = 32;

type Body = { k: typeof KIND; d: string; n: string; x: number; p: string | null };

export function sealPinChallenge(deviceId: UserDeviceId, key: Buffer, now: Date = new Date(), previousNonceHash: string | null = null): string {
  const body: Body = {
    k: KIND,
    d: deviceId.toString(),
    n: randomBytes(NONCE_BYTES).toString('base64url'),
    x: now.getTime() + PIN_CHALLENGE_TTL_MS,
    p: previousNonceHash,
  };
  return sealUrl(JSON.stringify(body), key, KIND);
}

function isBody(b: unknown): b is Body {
  if (!isRecord(b)) return false;
  return b.k === KIND && typeof b.d === 'string' && /^\d+$/.test(b.d) && typeof b.n === 'string' && typeof b.x === 'number'
    && (b.p === null || (typeof b.p === 'string' && /^[a-f0-9]{64}$/.test(b.p)));
}

export function openPinChallenge(
  challenge: string,
  key: Buffer,
  now: Date = new Date(),
): { deviceId: UserDeviceId; nonceHash: string; previousNonceHash: string | null } | null {
  let body: unknown;
  try {
    body = JSON.parse(openUrl(challenge, key, KIND));
  } catch {
    return null;
  }
  if (!isBody(body) || body.x < now.getTime()) return null;
  return { deviceId: BigInt(body.d), nonceHash: createHash('sha256').update(body.n).digest('hex'), previousNonceHash: body.p };
}
