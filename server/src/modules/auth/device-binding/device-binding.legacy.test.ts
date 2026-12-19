import { generateKeyPairSync } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { streamUrlKey } from '../../streaming/url-seal';
import { credentialStamp, sealBindingTicket } from './binding-ticket';
import { DeviceBindingService } from './device-binding.service';

const query = (rows: unknown[]): unknown => {
  const chain: unknown = new Proxy({}, { get: (_, key) => key === 'then' ? (resolve: (rows: unknown[]) => unknown) => resolve(rows) : () => chain });
  return chain;
};
afterEach(() => vi.unstubAllEnvs());

it('marks a binding from a legacy ticket with SSO version zero', async () => {
  vi.stubEnv('STREAM_URL_SECRET', 'legacy-binding-test-only-secret');
  const credentials = { passwordHash: 'stored-password-hash', pinHash: null, azureObjectId: 'microsoft-id' };
  const user = { ...credentials, id: 31n, username: 'leader', ssoEnabled: true, ssoVersion: 1 };
  const tx = { select: vi.fn().mockReturnValueOnce(query([user])).mockReturnValueOnce(query([])), update: () => query([]) };
  const db = { transaction: (run: (tx: unknown) => Promise<unknown>) => run(tx) };
  const session = { accessToken: 'device-access-token' };
  const signInBoundDevice = vi.fn().mockResolvedValue(session);
  const devices = { register: async () => ({ id: 7n }), revokeSessionsInTx: vi.fn().mockResolvedValue(undefined) };
  const notifier = { record: async () => ({ id: 1n }), publish: vi.fn().mockResolvedValue(undefined) };
  const args = [db, { signInBoundDevice }, devices, notifier, vi.fn()] as unknown as ConstructorParameters<typeof DeviceBindingService>;
  const key = () => generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const bindingTicket = sealBindingTicket({ userId: 31n, installationId: 'legacy-phone', platform: 1, deviceName: null, purpose: 'login', stamp: credentialStamp(credentials) }, streamUrlKey());

  await expect(new DeviceBindingService(...args).bind({ bindingTicket, publicKey: key(), recoveryPublicKey: key(), pin: '739251' })).resolves.toEqual(session);
  expect(signInBoundDevice).toHaveBeenCalledWith(31n, 7n, 0, tx);
});
