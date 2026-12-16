import { createHash, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sealUrl } from '../../streaming/url-seal';
import { sealBindingTicket } from './binding-ticket';
import { PIN_CHALLENGE_TTL_MS, openPinChallenge, sealPinChallenge } from './pin-challenge';

const key = randomBytes(32);
const now = new Date('2026-12-15T12:00:00.000Z');

describe('pin challenge', () => {
  it('opens to its device and a 64-character nonce hash', () => {
    const opened = openPinChallenge(sealPinChallenge(7n, key, now), key, now);
    expect(opened?.deviceId).toBe(7n);
    expect(opened?.nonceHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('gives every challenge a different nonce', () => {
    const a = openPinChallenge(sealPinChallenge(7n, key, now), key, now);
    const b = openPinChallenge(sealPinChallenge(7n, key, now), key, now);
    expect(a?.nonceHash).not.toBe(b?.nonceHash);
  });

  it.each(['null', '42', '"text"'])('is null when the sealed body is %s', (body) => {
    expect(openPinChallenge(sealUrl(body, key, 'pin-challenge'), key, now)).toBeNull();
  });

  it('is null after 60 seconds', () => {
    expect(PIN_CHALLENGE_TTL_MS).toBe(60_000);
    const challenge = sealPinChallenge(7n, key, now);
    expect(openPinChallenge(challenge, key, new Date(now.getTime() + PIN_CHALLENGE_TTL_MS + 1))).toBeNull();
  });

  it('is null for a binding ticket', () => {
    const ticket = sealBindingTicket(
      { userId: 1n, installationId: 'x', platform: 1, deviceName: null, purpose: 'login', stamp: 's' },
      key,
      now,
    );
    expect(openPinChallenge(ticket, key, now)).toBeNull();
  });

  it('hash is sha256 of something other than the challenge text', () => {
    const challenge = sealPinChallenge(7n, key, now);
    expect(openPinChallenge(challenge, key, now)?.nonceHash).not.toBe(createHash('sha256').update(challenge).digest('hex'));
  });
});
