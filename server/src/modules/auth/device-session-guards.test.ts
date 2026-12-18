import { afterEach, expect, it, vi } from 'vitest';
import { signAccessToken } from '../../common/auth/access-token';
import { RealtimeEmitterService } from '../../common/realtime-bus/realtime-emitter.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { StreamingService } from '../streaming/streaming.service';
import { AuthService } from './auth.service';
import { TokensService } from './tokens.service';

const query = (rows: unknown[]): unknown => {
  const chain: unknown = new Proxy({}, { get: (_, key) => key === 'then' ? (resolve: (rows: unknown[]) => unknown) => resolve(rows) : () => chain });
  return chain;
};
const database = (...results: unknown[][]) => {
  const update = vi.fn(() => query([]));
  const db = { select: vi.fn(() => query(results.shift() ?? [])), update, transaction: async (run: (tx: unknown) => Promise<unknown>) => run({ ...db }) };
  return db;
};
afterEach(() => vi.unstubAllEnvs());

it('does not issue a bound-device session after the device was PIN locked', async () => {
  const db = database([{ Id: 31n, RoleCode: 'TEAM_LEADER' }], [{ installationId: 'phone', version: 2, lockedAt: new Date() }]);
  const issueRefreshToken = vi.fn();
  const args = [db, { issueRefreshToken }, {}, {}, vi.fn(), {}, {}, {}] as unknown as ConstructorParameters<typeof AuthService>;
  await expect(new AuthService(...args).signInBoundDevice(31n, 7n)).rejects.toMatchObject({ code: 'DEVICE_PIN_LOCKED' });
  expect(issueRefreshToken).not.toHaveBeenCalled();
});

it.each([null, new Date()])('rejects a legacy refresh token with a stale device version (revoked at %s)', async (RevokedAt) => {
  const db = database(
    [{ Id: 1n, UserId: 31n, UserDeviceId: 7n, SsoVersion: null }], [],
    [{ version: 2, lockedAt: null }],
    [{ Id: 1n, UserId: 31n, UserDeviceId: 7n, DeviceSessionVersion: null, RevokedAt }],
  );
  await expect(new TokensService(db as unknown as ConstructorParameters<typeof TokensService>[0]).rotate('legacy-refresh')).rejects.toMatchObject({ code: 'DEVICE_SESSION_REVOKED' });
  expect(db.update).toHaveBeenCalledTimes(RevokedAt === null ? 1 : 0);
});

it('refuses a realtime handshake from a legacy token after its device version changed', async () => {
  vi.stubEnv('JWT_ACCESS_SECRET', 'legacy-session-test-only-secret-0123456789');
  const token = await signAccessToken({ sub: '31', username: 'leader', roleId: '3', roleCode: 'TEAM_LEADER', permissions: [], did: '7', ssoVersion: null });
  const db = database([{ Id: 31n, RoleId: 3n, RoleCode: 'TEAM_LEADER' }], [{ version: 2, lockedAt: null }]);
  const gateway = new RealtimeGateway(db as unknown as ConstructorParameters<typeof RealtimeGateway>[0], new RealtimeEmitterService());
  let middleware!: (socket: unknown, next: (error?: Error) => void) => void;
  gateway.afterInit({ use: (fn: typeof middleware) => { middleware = fn; } } as unknown as Parameters<RealtimeGateway['afterInit']>[0]);
  const next = vi.fn();
  middleware({ handshake: { auth: { token } }, data: {} }, next);
  await vi.waitFor(() => expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'unauthorized' })));
});

it('ends a legacy live stream when its phone session version changed', async () => {
  vi.stubEnv('STREAM_URL_SECRET', 'legacy-stream-test-only-secret');
  const token = 'a'.repeat(43);
  const db = database(
    [{ Id: 1n, UserId: 31n, UserDeviceId: 7n, DeviceSessionVersion: null, DeviceId: 9n, SessionType: 1, SessionToken: token, LastAccessAt: new Date() }],
    [{ enabled: true, deleted: false, status: 1, missingSince: null }],
    [{ roleId: 3n, roleCode: 'OPERATOR' }], [{ version: 2, lockedAt: null }],
  );
  const fetchMedia = vi.fn();
  const args = [db, { getInt: async () => 120, getBool: async () => true }, { roleGrants: async () => ['streaming:view-live'] }, { fetchMedia }, {}, {}, {}] as unknown as ConstructorParameters<typeof StreamingService>;
  await expect(new StreamingService(...args).media(token, 'sealed-media')).rejects.toMatchObject({ status: 404 });
  expect(fetchMedia).not.toHaveBeenCalled();
  expect(db.update).toHaveBeenCalledOnce();
});
