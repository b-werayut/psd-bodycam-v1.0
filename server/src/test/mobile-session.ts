import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import type supertest from 'supertest';

export const TEST_PIN = '258147';

export type DeviceKeyPair = { publicKey: string; sign(message: string): string };

export function deviceKeyPair(): DeviceKeyPair {
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return {
    publicKey: pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    sign: (message) => sign('sha256', Buffer.from(message), pair.privateKey).toString('base64'),
  };
}

export type TestDevice = {
  installationId: string;
  platform: 1 | 2;
  deviceName?: string;
  key: DeviceKeyPair;
  recovery: DeviceKeyPair;
};

export function testDevice(overrides: Partial<Omit<TestDevice, 'key' | 'recovery'>> = {}): TestDevice {
  return {
    installationId: randomUUID(),
    platform: 1,
    deviceName: 'Pixel 8',
    ...overrides,
    key: deviceKeyPair(),
    recovery: deviceKeyPair(),
  };
}

export const deviceBody = (device: TestDevice) => ({
  installationId: device.installationId,
  platform: device.platform,
  ...(device.deviceName !== undefined ? { deviceName: device.deviceName } : {}),
});

export function bindDevice(
  http: ReturnType<typeof supertest>,
  bindingTicket: string,
  device: TestDevice,
  extra: Record<string, unknown> = {},
): supertest.Test {
  return http.post('/api/auth/device-binding').send({
    bindingTicket,
    publicKey: device.key.publicKey,
    recoveryPublicKey: device.recovery.publicKey,
    pin: TEST_PIN,
    ...extra,
  });
}

export async function mobileSignIn(
  http: ReturnType<typeof supertest>,
  username: string,
  password: string,
  device: TestDevice = testDevice(),
  extra: Record<string, unknown> = {},
): Promise<supertest.Response> {
  const login = await http.post('/api/auth/login').send({ username, password, device: deviceBody(device) });
  if (login.status !== 200 || typeof login.body.bindingTicket !== 'string') {
    throw new Error(`mobile login failed: ${login.status} ${JSON.stringify(login.body)}`);
  }
  return bindDevice(http, login.body.bindingTicket, device, extra);
}

export async function phoneBearerFor(
  http: ReturnType<typeof supertest>,
  username: string,
  password: string,
): Promise<string> {
  const session = await mobileSignIn(http, username, password);
  if (session.status !== 200) throw new Error(`device binding failed: ${session.status} ${JSON.stringify(session.body)}`);
  return `Bearer ${session.body.accessToken as string}`;
}
