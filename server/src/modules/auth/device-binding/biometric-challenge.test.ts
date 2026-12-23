import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sealUrl } from '../../streaming/url-seal';
import { openBiometricChallenge, sealBiometricChallenge } from './biometric-challenge';
import { PIN_CHALLENGE_TTL_MS } from './pin-challenge';

const key = randomBytes(32);
const now = Date.parse('2026-12-24T10:00:00.000Z');
const body = { deviceId: '7', version: 'v1', expiresAt: now + 1_000 };
const seal = (value: unknown) => sealUrl(JSON.stringify(value), key, 'biometric-challenge');

describe('biometric challenge', () => {
  it('opens to the sealed version for the same device until it expires', () => {
    const challenge = sealBiometricChallenge(7n, 'v1', key, now);
    expect(openBiometricChallenge(challenge, 7n, key, now + PIN_CHALLENGE_TTL_MS - 1)).toBe('v1');
    expect(openBiometricChallenge(challenge, 7n, key, now + PIN_CHALLENGE_TTL_MS)).toBeNull();
    expect(openBiometricChallenge(challenge, 8n, key, now)).toBeNull();
  });

  it('is null for garbage or another key', () => {
    expect(openBiometricChallenge('garbage', 7n, key, now)).toBeNull();
    expect(openBiometricChallenge(sealBiometricChallenge(7n, 'v1', key, now), 7n, randomBytes(32), now)).toBeNull();
  });

  it.each([[null], [42], [[]], [{ ...body, version: 1 }], [{ ...body, expiresAt: 'later' }]])('is null when the sealed body is %j', (value) => {
    expect(openBiometricChallenge(seal(value), 7n, key, now)).toBeNull();
  });
});
