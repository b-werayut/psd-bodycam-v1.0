import { openUrl, sealUrl } from '../../streaming/url-seal';
import { PIN_CHALLENGE_TTL_MS } from './pin-challenge';
import { isRecord } from '../../../common/validation/record';
import type { UserDeviceId } from '../../../db/ids';

const PURPOSE = 'biometric-challenge';

export function sealBiometricChallenge(deviceId: UserDeviceId, version: string, key: Buffer, now = Date.now()): string {
  return sealUrl(JSON.stringify({ deviceId: deviceId.toString(), version, expiresAt: now + PIN_CHALLENGE_TTL_MS }), key, PURPOSE);
}

export function openBiometricChallenge(challenge: string, deviceId: UserDeviceId, key: Buffer, now = Date.now()): string | null {
  try {
    const body: unknown = JSON.parse(openUrl(challenge, key, PURPOSE));
    if (
      !isRecord(body) ||
      body.deviceId !== deviceId.toString() ||
      typeof body.version !== 'string' ||
      typeof body.expiresAt !== 'number' ||
      body.expiresAt <= now
    ) {
      return null;
    }
    return body.version;
  } catch {
    return null;
  }
}
