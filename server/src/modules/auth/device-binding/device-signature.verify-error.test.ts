import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { verifyDeviceSignature } from './device-signature';

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return {
    ...actual,
    verify: () => {
      throw new Error('unsupported signature');
    },
  };
});

describe('verifyDeviceSignature when the crypto library throws', () => {
  it('answers false', () => {
    const spki = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
    expect(verifyDeviceSignature(spki, 'm', 'c2lnbmF0dXJl')).toBe(false);
  });
});
