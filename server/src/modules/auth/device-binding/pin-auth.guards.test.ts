import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { PinAuthService } from './pin-auth.service';
import { sealBiometricChallenge } from './biometric-challenge';
import { sealPinChallenge } from './pin-challenge';
import { streamUrlKey } from '../../streaming/url-seal';
import { hashPassword } from '../../../common/auth/password';

const query = (rows: unknown[]): unknown => {
  const chain: unknown = new Proxy({}, { get: (_, key) => key === 'then' ? (resolve: (rows: unknown[]) => unknown) => resolve(rows) : () => chain });
  return chain;
};
const daily = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const recovery = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const biometric = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const spki = (pair: typeof daily) => pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const signature = (pair: typeof daily, text: string) => sign('sha256', Buffer.from(text), pair.privateKey).toString('base64');
afterEach(() => vi.unstubAllEnvs());

function setup(over: Record<string, unknown> = {}) {
  vi.stubEnv('STREAM_URL_SECRET', 'pin-guards-test-only-secret');
  const device = { id: 7n, userId: 31n, username: 'leader', publicKey: spki(daily), recoveryPublicKey: spki(recovery), biometricPublicKey: spki(biometric), biometricChallengeVersion: 'v1', sessionVersion: 2, isRevoked: false, boundAt: new Date(), active: true, lockedAt: null, pinHash: null, failedCount: 0, ...over };
  const tx = { select: (fields: Record<string, unknown>) => query('username' in fields ? (over.missing ? [] : [device]) : [{ userId: 31n, id: 31n }]), update: () => query([]) };
  const db = { ...tx, transaction: (run: (tx: unknown) => Promise<unknown>) => run(tx) };
  const identity = { verify: async () => ({ id: 31n }) };
  const auth = { signInBoundDevice: async () => ({ accessToken: 'device-token', user: { id: '31', username: 'leader' } }) };
  const notifier = { record: async () => ({ id: 'notice' }), publish: async () => undefined };
  const args = [db, auth, identity, notifier, {}, vi.fn()] as unknown as ConstructorParameters<typeof PinAuthService>;
  return { service: new PinAuthService(...args), device };
}

it('enrolls and signs in with valid biometric credentials on an unlocked device', async () => {
  const { service } = setup({ pinHash: await hashPassword('739251') });
  const challenge = sealBiometricChallenge(7n, 'v1', streamUrlKey());
  const publicKey = spki(biometric);
  await expect(service.enableBiometric(31n, 7n, {
    deviceId: '7', publicKey, challenge, signature: signature(biometric, challenge),
    deviceSignature: signature(daily, `biometric-enable:${challenge}:${publicKey}`), currentPin: '739251',
  }, 2)).resolves.toBeUndefined();
  await expect(service.loginWithBiometric({ deviceId: '7', challenge, signature: signature(biometric, challenge) })).resolves.toMatchObject({ accessToken: 'device-token', user: { id: '31' } });
});

it('returns a biometric challenge without revealing that a device does not exist', async () => {
  vi.stubEnv('STREAM_URL_SECRET', 'pin-guards-test-only-secret');
  const args = [{ select: () => query([]) }, {}, {}, {}, {}, vi.fn()] as unknown as ConstructorParameters<typeof PinAuthService>;
  expect(await new PinAuthService(...args).biometricChallenge('7')).toMatchObject({ challenge: expect.any(String), expiresIn: 60 });
});

it('refuses biometric enrollment without a device public key', async () => {
  const { service } = setup({ publicKey: null });
  await expect(service.enableBiometric(31n, 7n, { deviceId: '7', publicKey: spki(biometric) } as never)).rejects.toMatchObject({ code: 'FORBIDDEN' });
});

it('rejects an invalid biometric public key before enrollment', async () => {
  const { service } = setup();
  await expect(service.enableBiometric(31n, 7n, { deviceId: '7', publicKey: 'invalid' } as never)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
});

it('refuses to disable biometrics without a bound session', async () => {
  const { service } = setup();
  await expect(service.disableBiometric(31n, null)).rejects.toMatchObject({ code: 'FORBIDDEN' });
});

it('refuses to change the PIN without a bound session', async () => {
  const { service } = setup();
  await expect(service.change(31n, null, { currentPin: '739251', newPin: '840362' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
});

it('refuses to disable biometrics for another account', async () => {
  const { service } = setup({ userId: 32n });
  await expect(service.disableBiometric(31n, 7n)).rejects.toMatchObject({ code: 'FORBIDDEN' });
});

it('rejects biometric login when the device disappeared', async () => {
  const { service } = setup({ missing: true });
  await expect(service.loginWithBiometric({ deviceId: '7', challenge: 'unused', signature: 'unused' })).rejects.toMatchObject({ code: 'BIOMETRIC_CHALLENGE_INVALID' });
});

it('does not enroll biometrics when the PIN is invalid, including a device with no recovery key', async () => {
  const { service } = setup({ recoveryPublicKey: null });
  const challenge = sealBiometricChallenge(7n, 'v1', streamUrlKey());
  const publicKey = spki(biometric);
  await expect(service.enableBiometric(31n, 7n, { deviceId: '7', publicKey, challenge, signature: signature(biometric, challenge), deviceSignature: signature(daily, `biometric-enable:${challenge}:${publicKey}`), currentPin: '739251' })).rejects.toMatchObject({ code: 'PIN_INVALID' });
});

it.each([
  { pinHash: null, code: 'DEVICE_REVOKED' },
  { pinHash: 'hash', lockedAt: new Date(), code: 'DEVICE_PIN_LOCKED' },
])('rejects biometric login when device credentials are unusable ($code)', async ({ code, ...over }) => {
  const { service } = setup(over);
  const challenge = sealBiometricChallenge(7n, 'v1', streamUrlKey());
  await expect(service.loginWithBiometric({ deviceId: '7', challenge, signature: signature(biometric, challenge) })).rejects.toMatchObject({ code });
});

it('rejects a biometric challenge signed with another key', async () => {
  const { service } = setup({ pinHash: 'hash' });
  const challenge = sealBiometricChallenge(7n, 'v1', streamUrlKey());
  await expect(service.loginWithBiometric({ deviceId: '7', challenge, signature: signature(daily, challenge) })).rejects.toMatchObject({ code: 'BIOMETRIC_CHALLENGE_INVALID' });
});

it.each([{ publicKey: null }, { recoveryPublicKey: null }, {}])('refuses PIN recovery when keys are missing or its challenge was consumed (%j)', async (over) => {
  const { service } = setup(over);
  const challenge = sealPinChallenge(7n, streamUrlKey());
  await expect(service.reset({ deviceId: '7', employeeCode: 'EMP-31', phone: '0812345678', newPin: '739251', challenge, signature: signature(recovery, `pin-reset:${challenge}:739251`) })).rejects.toMatchObject({ code: Object.keys(over).length ? 'RECOVERY_KEY_INVALID' : 'PIN_CHALLENGE_INVALID' });
});

it.each([{ lockedAt: new Date(), code: 'DEVICE_PIN_LOCKED' }, { sessionVersion: 3, code: 'DEVICE_SESSION_REVOKED' }])('refuses settings changes from a locked or stale device ($code)', async ({ code, ...over }) => {
  const { service } = setup(over);
  await expect(service.disableBiometric(31n, 7n, 2)).rejects.toMatchObject({ code });
});
