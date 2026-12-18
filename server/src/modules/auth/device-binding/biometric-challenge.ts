import { openUrl, sealUrl } from '../../streaming/url-seal';
import { PIN_CHALLENGE_TTL_MS } from './pin-challenge';

const PURPOSE = 'biometric-challenge';

export function sealBiometricChallenge(deviceId: bigint, version: string, key: Buffer, now = Date.now()): string {
  return sealUrl(JSON.stringify({ deviceId: deviceId.toString(), version, expiresAt: now + PIN_CHALLENGE_TTL_MS }), key, PURPOSE);
}

export function openBiometricChallenge(challenge: string, deviceId: bigint, key: Buffer, now = Date.now()): string | null {
  try {
    const body = JSON.parse(openUrl(challenge, key, PURPOSE)) as { deviceId: string; version: string; expiresAt: number };
    if (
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
