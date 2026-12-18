import { createPublicKey, verify, type KeyObject } from 'node:crypto';

const DEVICE_KEY_CURVE = 'prime256v1';

function devicePublicKey(spkiBase64: string): KeyObject | null {
  if (!spkiBase64) return null;
  try {
    const key = createPublicKey({ key: Buffer.from(spkiBase64, 'base64'), format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== DEVICE_KEY_CURVE) return null;
    return key;
  } catch {
    return null;
  }
}

export function isDevicePublicKey(spkiBase64: string): boolean {
  return devicePublicKey(spkiBase64) !== null;
}

export function canonicalDevicePublicKey(spkiBase64: string): string | null {
  const key = devicePublicKey(spkiBase64);
  if (!key) return null;
  try {
    const uncompressed = createPublicKey({ key: key.export({ format: 'jwk' }), format: 'jwk' });
    return uncompressed.export({ type: 'spki', format: 'der' }).toString('base64');
  } catch {
    return null;
  }
}

export function verifyDeviceSignature(spkiBase64: string, message: string, derSignatureBase64: string): boolean {
  const key = devicePublicKey(spkiBase64);
  if (!key || !derSignatureBase64) return false;
  try {
    return verify('sha256', Buffer.from(message), key, Buffer.from(derSignatureBase64, 'base64'));
  } catch {
    return false;
  }
}
