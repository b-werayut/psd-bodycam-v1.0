import { ECDH, generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalDevicePublicKey, isDevicePublicKey, verifyDeviceSignature } from './device-signature';

const ecKey = () => {
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const spki = pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const signB64 = (message: string) => sign('sha256', Buffer.from(message), pair.privateKey).toString('base64');
  return { spki, signB64 };
};

describe('isDevicePublicKey', () => {
  it('accepts a P-256 key in SPKI base64', () => {
    expect(isDevicePublicKey(ecKey().spki)).toBe(true);
  });

  it('rejects an RSA key', () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
    expect(isDevicePublicKey(rsa.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'))).toBe(false);
  });

  it('rejects a P-384 key', () => {
    const p384 = generateKeyPairSync('ec', { namedCurve: 'P-384' });
    expect(isDevicePublicKey(p384.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'))).toBe(false);
  });

  it.each(['', 'not-base64!!', 'AAAA'])('rejects %j', (raw) => {
    expect(isDevicePublicKey(raw)).toBe(false);
  });
});

describe('verifyDeviceSignature', () => {
  it('accepts a DER signature of the exact message', () => {
    const key = ecKey();
    expect(verifyDeviceSignature(key.spki, 'challenge-1', key.signB64('challenge-1'))).toBe(true);
  });

  it('rejects a signature of another message', () => {
    const key = ecKey();
    expect(verifyDeviceSignature(key.spki, 'challenge-1', key.signB64('challenge-2'))).toBe(false);
  });

  it('rejects a signature made by another key', () => {
    expect(verifyDeviceSignature(ecKey().spki, 'challenge-1', ecKey().signB64('challenge-1'))).toBe(false);
  });

  it('returns false for a broken key or signature instead of throwing', () => {
    const key = ecKey();
    expect(verifyDeviceSignature('broken', 'm', key.signB64('m'))).toBe(false);
    expect(verifyDeviceSignature(key.spki, 'm', 'broken')).toBe(false);
  });
});

it('normalizes compressed and uncompressed representations of the same P-256 public key', () => {
  const { spki } = ecKey();
  const compressedPoint = ECDH.convertKey(Buffer.from(spki, 'base64').subarray(-65), 'prime256v1', undefined, undefined, 'compressed');
  const header = Buffer.from('3039301306072a8648ce3d020106082a8648ce3d030107032200', 'hex');
  const compressedSpki = Buffer.concat([header, Buffer.from(compressedPoint)]).toString('base64');
  expect(compressedSpki).not.toBe(spki);
  expect(canonicalDevicePublicKey(compressedSpki)).toBe(canonicalDevicePublicKey(spki));
});
