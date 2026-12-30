import { describe, expect, it } from 'vitest';
import { checkProdEnv, summarizeReadiness } from './prod-readiness';

const base: NodeJS.ProcessEnv = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://u:p@db/app',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  CORS_ORIGINS: 'https://bwc.example',
  COOKIE_SECURE: 'true',
  COOKIE_SAMESITE: 'lax',
  TRUST_PROXY: '1',
  REDIS_URL: 'redis://r:6379',
  AZURE_AD_TENANT_ID: '00000000-0000-0000-0000-000000000001',
  AZURE_AD_CLIENT_ID: '00000000-0000-0000-0000-000000000002',
  DSS_DRIVER: 'dss',
  DSS_BASE_URL: 'http://dss-services:3004',
  DSS_API_KEY: 'd'.repeat(32),
};

const level = (env: NodeJS.ProcessEnv, id: string) =>
  checkProdEnv(env).find((c) => c.id === id)?.level;

describe('checkProdEnv', () => {
  it('a ready env has no failures', () => {
    expect(summarizeReadiness(checkProdEnv(base)).fail).toBe(0);
  });

  it('no BOOKING_INBOUND_SECRETS ⇒ warn', () => {
    expect(level(base, 'BOOKING_INBOUND_SECRETS')).toBe('warn');
    expect(level({ ...base, BOOKING_INBOUND_SECRETS: ',' }, 'BOOKING_INBOUND_SECRETS')).toBe('warn');
  });

  it('a weak BOOKING_INBOUND_SECRETS (shorter than 32, or a CHANGE_ME placeholder) ⇒ fail', () => {
    const check = (secrets: string) =>
      checkProdEnv({ ...base, BOOKING_INBOUND_SECRETS: secrets }).find((c) => c.id === 'BOOKING_INBOUND_SECRETS');
    expect(check('s')?.level).toBe('fail');
    expect(check('s')?.message).toContain('BOOKING_INBOUND_SECRETS');
    expect(check('CHANGE_ME')?.level).toBe('fail');
    expect(check(`CHANGE_ME_${'x'.repeat(40)}`)?.level).toBe('fail');
    expect(check('x'.repeat(31))?.level).toBe('fail');
    expect(check(`${'a'.repeat(32)},short`)?.level).toBe('fail');
    expect(check('short-secret')?.message).not.toContain('short-secret');
  });

  it('BOOKING_INBOUND_SECRETS of 32+ characters ⇒ pass', () => {
    expect(level({ ...base, BOOKING_INBOUND_SECRETS: 'x'.repeat(32) }, 'BOOKING_INBOUND_SECRETS')).toBe('pass');
    expect(
      level({ ...base, BOOKING_INBOUND_SECRETS: `${'a'.repeat(32)},${'b'.repeat(64)}` }, 'BOOKING_INBOUND_SECRETS'),
    ).toBe('pass');
  });

  it('fails a short JWT secret', () => {
    expect(level({ ...base, JWT_ACCESS_SECRET: 'short' }, 'JWT_ACCESS_SECRET')).toBe('fail');
  });

  it.each([
    ['JWT_ACCESS_SECRET', 'CHANGE_ME_random_at_least_32_characters'],
    ['CORS_ORIGINS', 'https://CHANGE_ME_WEB_DOMAIN'],
    ['DATABASE_URL', 'postgres://CHANGE_ME_USER:CHANGE_ME@db:5432/app'],
    ['REDIS_URL', 'redis://CHANGE_ME_REDIS_HOST:6379'],
    ['DSS_BASE_URL', 'http://CHANGE_ME_DSS_HOST:3004'],
    ['STREAM_URL_SECRET', 'change_me_random_secret'],
    ['GRAPH_CLIENT_SECRET', 'CHANGE_ME'],
  ])('fails %s once while it still holds the example value, without printing it', (id, value) => {
    const found = checkProdEnv({ ...base, [id]: value }).filter((c) => c.id === id);
    expect(found).toEqual([{ id, level: 'fail', message: expect.stringContaining('CHANGE_ME value from the example file') }]);
    expect(found[0].message).not.toContain(value === 'CHANGE_ME' ? 'CHANGE_ME_' : value);
  });

  it('fails wildcard and missing CORS origins', () => {
    expect(level({ ...base, CORS_ORIGINS: '*' }, 'CORS_ORIGINS')).toBe('fail');
    expect(level({ ...base, CORS_ORIGINS: '' }, 'CORS_ORIGINS')).toBe('fail');
  });

  it('warns on non-https origin, fails insecure cookie, redis, database', () => {
    expect(level({ ...base, CORS_ORIGINS: 'http://bwc.example' }, 'CORS_ORIGINS')).toBe('warn');
    expect(level({ ...base, COOKIE_SECURE: 'false' }, 'COOKIE_SECURE')).toBe('fail');
    expect(level({ ...base, REDIS_URL: '' }, 'REDIS_URL')).toBe('fail');
    expect(level({ ...base, DATABASE_URL: '' }, 'DATABASE_URL')).toBe('fail');
  });

  it('fails TRUST_PROXY=true and bad SameSite', () => {
    expect(level({ ...base, TRUST_PROXY: 'true' }, 'TRUST_PROXY')).toBe('fail');
    expect(level({ ...base, COOKIE_SAMESITE: 'bogus' }, 'COOKIE_SAMESITE')).toBe('fail');
  });

  it('fails when SEED_DEMO_PASSWORD is set in prod', () => {
    expect(level({ ...base, SEED_DEMO_PASSWORD: 'x' }, 'SEED_DEMO_PASSWORD')).toBe('fail');
    expect(checkProdEnv(base).map((c) => c.id)).not.toContain('SEED_DEMO_PASSWORD');
  });

  it('INITIAL_ADMIN_*: absent without a password, warns while set, fails when invalid', () => {
    const admin = { INITIAL_ADMIN_USERNAME: 'admin', INITIAL_ADMIN_FIRST_NAME: 'Admin', INITIAL_ADMIN_PASSWORD: 'x'.repeat(12) };
    expect(checkProdEnv({ ...base, INITIAL_ADMIN_USERNAME: 'admin' }).map((c) => c.id)).not.toContain('INITIAL_ADMIN_*');
    expect(level({ ...base, ...admin }, 'INITIAL_ADMIN_*')).toBe('warn');
    expect(level({ ...base, ...admin, INITIAL_ADMIN_PASSWORD: 'short' }, 'INITIAL_ADMIN_*')).toBe('fail');
    expect(level({ ...base, ...admin, INITIAL_ADMIN_USERNAME: '' }, 'INITIAL_ADMIN_*')).toBe('fail');
  });

  it('fails half-configured Azure AD', () => {
    expect(level({ ...base, AZURE_AD_CLIENT_ID: '' }, 'AZURE_AD_*')).toBe('fail');
  });

  it('device refresh TTL passes at 720 hours when unset and names the mobile app', () => {
    const check = checkProdEnv(base).find((c) => c.id === 'REFRESH_TOKEN_TTL_HOURS_DEVICE');
    expect(check?.level).toBe('pass');
    expect(check?.message).toContain('720');
    expect(check?.message).not.toContain('/users page');
  });

  it('push driver mock in production warns that pushes are not delivered', () => {
    const check = checkProdEnv(base).find((c) => c.id === 'PUSH_PROVIDER_DRIVER');
    expect(check).toEqual({ id: 'PUSH_PROVIDER_DRIVER', level: 'warn', message: 'push notifications are not delivered (driver mock)' });
  });

  it('push driver fcm fails without credentials and passes with them', () => {
    expect(level({ ...base, PUSH_PROVIDER_DRIVER: 'fcm' }, 'PUSH_PROVIDER_DRIVER')).toBe('fail');
    const ready = {
      ...base,
      PUSH_PROVIDER_DRIVER: 'fcm',
      FCM_PROJECT_ID: 'p',
      FCM_CLIENT_EMAIL: 'e@p.iam.gserviceaccount.com',
      FCM_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----',
    };
    expect(level(ready, 'PUSH_PROVIDER_DRIVER')).toBe('pass');
  });

  it('includes refresh TTL checks and none of the later-phase ids', () => {
    const ids = checkProdEnv(base).map((c) => c.id);
    expect(ids).toContain('REFRESH_TOKEN_TTL_HOURS');
    expect(ids).toContain('REFRESH_TOKEN_TTL_HOURS_DEVICE');
    for (const gone of ['ROAD_MATCH_DRIVER', 'OSRM_URL', 'STORAGE_LOCAL_DIR', 'MINIO_*', 'STREAM_PROVIDER_DRIVER', 'GPS_POLL_ENABLED', 'INTEGRATION_WEBHOOK_SECRET'])
      expect(ids).not.toContain(gone);
  });

  it('DSS: the simulator driver, a missing URL or key fails; a short key warns', () => {
    expect(level(base, 'DSS_DRIVER')).toBe('pass');
    const noDriver = { ...base };
    delete noDriver.DSS_DRIVER;
    expect(level(noDriver, 'DSS_DRIVER')).toBe('fail');
    expect(level({ ...base, DSS_DRIVER: 'mock' }, 'DSS_DRIVER')).toBe('fail');
    expect(level({ ...base, DSS_BASE_URL: '' }, 'DSS_BASE_URL')).toBe('fail');
    expect(level({ ...base, DSS_API_KEY: '' }, 'DSS_API_KEY')).toBe('fail');
    expect(level({ ...base, DSS_API_KEY: 'short' }, 'DSS_API_KEY')).toBe('warn');
  });

  it('warns when NODE_ENV is not production', () => {
    expect(level({ ...base, NODE_ENV: 'development' }, 'NODE_ENV')).toBe('warn');
  });

  it.each([
    ['none', 'cookie becomes third-party'],
    ['strict', 'arrives from an external link'],
  ])('explains the effect of SameSite=%s on sign-in', (mode, reason) => {
    expect(checkProdEnv({ ...base, COOKIE_SAMESITE: mode })).toContainEqual({
      id: 'COOKIE_SAMESITE', level: 'warn', message: expect.stringContaining(reason),
    });
  });

  it('reports missing origin and JWT configuration while using the lax cookie default', () => {
    const checks = checkProdEnv({ ...base, NODE_ENV: undefined, CORS_ORIGINS: undefined, JWT_ACCESS_SECRET: undefined, COOKIE_SAMESITE: undefined });
    expect(checks).toEqual(expect.arrayContaining([
      { id: 'NODE_ENV', level: 'warn', message: expect.stringContaining('(not set)') },
      { id: 'CORS_ORIGINS', level: 'fail', message: expect.stringContaining('not set') },
      { id: 'JWT_ACCESS_SECRET', level: 'fail', message: 'not set' },
      { id: 'COOKIE_SAMESITE', level: 'pass', message: expect.stringContaining('lax') },
    ]));
    expect(summarizeReadiness(checks).ok).toBe(false);
  });

  it.each([
    ['off', 'warn', 'proxy trust is off'],
    ['127.0.0.1,10.0.0.0/8', 'pass', '127.0.0.1, 10.0.0.0/8'],
  ])('reports the implications of trust proxy %s', (value, expectedLevel, reason) => {
    expect(checkProdEnv({ ...base, TRUST_PROXY: value })).toContainEqual({
      id: 'TRUST_PROXY', level: expectedLevel, message: expect.stringContaining(reason),
    });
  });

  it.each([
    ['not-hours', 'is invalid'],
    ['25', 'Shared machines stay logged in this long'],
  ])('flags a web refresh TTL of %s', (hours, reason) => {
    expect(checkProdEnv({ ...base, REFRESH_TOKEN_TTL_HOURS: hours })).toContainEqual({
      id: 'REFRESH_TOKEN_TTL_HOURS', level: 'warn', message: expect.stringContaining(reason),
    });
  });

  it.each([
    ['true', 'warn', 'only username + password'],
    ['false', 'fail', 'no way to sign in'],
  ])('reports missing SSO with password login set to %s', (auth, expectedLevel, reason) => {
    expect(checkProdEnv({ ...base, AZURE_AD_TENANT_ID: undefined, AZURE_AD_CLIENT_ID: undefined, AUTH_PASSWORD_LOGIN_ENABLED: auth })).toContainEqual({
      id: 'AZURE_AD_*', level: expectedLevel, message: expect.stringContaining(reason),
    });
  });

  it.each([
    [{ AZURE_AD_TENANT_ID: undefined }, 'AZURE_AD_TENANT_ID (not set)'],
    [{ AZURE_AD_TENANT_ID: 'tenant', AZURE_AD_CLIENT_ID: 'client' }, 'AZURE_AD_TENANT_ID (not a GUID), AZURE_AD_CLIENT_ID (not a GUID)'],
  ])('identifies the invalid SSO field in %j', (env, reason) => {
    expect(checkProdEnv({ ...base, ...env })).toContainEqual({
      id: 'AZURE_AD_*', level: 'fail', message: expect.stringContaining(reason),
    });
  });

  it('reports an invalid inbound auth mode and an unset DSS signing key', () => {
    expect(checkProdEnv({ ...base, BOOKING_INBOUND_AUTH: 'invalid', DSS_API_KEY: undefined })).toEqual(expect.arrayContaining([
      { id: 'BOOKING_INBOUND_SECRETS', level: 'fail', message: expect.stringContaining('BOOKING_INBOUND_AUTH') },
      { id: 'DSS_API_KEY', level: 'fail', message: expect.stringContaining('not set') },
    ]));
  });
});
