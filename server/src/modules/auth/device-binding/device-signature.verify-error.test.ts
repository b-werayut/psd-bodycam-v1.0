import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { canonicalDevicePublicKey, verifyDeviceSignature } from './device-signature';

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return {
    ...actual,
    createPublicKey: vi.fn(actual.createPublicKey),
    verify: () => {
      throw new Error('unsupported signature');
    },
  };
});

it('rejects an invalid key during canonicalization', () => {
  expect(canonicalDevicePublicKey('broken')).toBeNull();
});

it('returns null if re-encoding a valid device key fails', async () => {
  const actual = await vi.importActual<typeof import('node:crypto')>('node:crypto');
  const spki = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  vi.mocked(createPublicKey).mockImplementationOnce(actual.createPublicKey).mockImplementationOnce(() => {
    throw new Error('key conversion failed');
  });
  expect(canonicalDevicePublicKey(spki)).toBeNull();
});

describe('verifyDeviceSignature when the crypto library throws', () => {
  it('answers false', () => {
    const spki = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
    expect(verifyDeviceSignature(spki, 'm', 'c2lnbmF0dXJl')).toBe(false);
  });
});
