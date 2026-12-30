import { decodeJwt, SignJWT, type JWTPayload } from 'jose';
import { describe, expect, it } from 'vitest';
import { accessTokenOwner, accessTokenSecret, signAccessToken, verifyAccessToken } from './access-token';
import type { JwtPayload } from './auth-user';

const payload: JwtPayload = {
  sub: '42',
  username: 'operator1',
  roleId: '3',
  roleCode: 'OPERATOR',
  permissions: ['dashboard:view', 'tracking:view'],
};
const env = { JWT_ACCESS_SECRET: 'x'.repeat(40) };

describe('access token', () => {
  it('signs and verifies a payload (HS256)', async () => {
    const token = await signAccessToken(payload, env);
    expect(token.split('.')).toHaveLength(3);
    expect(await verifyAccessToken(token, env)).toMatchObject(payload);
  });

  it('carries the device id claim only when given', async () => {
    const withDevice = await verifyAccessToken(await signAccessToken({ ...payload, did: '17' }, env), env);
    expect(withDevice?.did).toBe('17');
    const web = await verifyAccessToken(await signAccessToken(payload, env), env);
    expect(web).not.toHaveProperty('did');
  });

  it('rejects a token signed with another secret', async () => {
    const token = await signAccessToken(payload, { JWT_ACCESS_SECRET: 'y'.repeat(40) });
    expect(await verifyAccessToken(token, env)).toBeNull();
  });

  it('rejects an expired token', async () => {
    const token = await signAccessToken(payload, { ...env, ACCESS_TOKEN_TTL: '1s' }, new Date(Date.now() - 60_000));
    expect(await verifyAccessToken(token, env)).toBeNull();
  });

  it('still names the owner of an expired token, but of no token it did not sign', async () => {
    const anHourAgo = new Date(Date.now() - 3_600_000);
    expect(await accessTokenOwner(await signAccessToken(payload, env), env)).toBe(42n);
    expect(await accessTokenOwner(await signAccessToken(payload, env, anHourAgo), env)).toBe(42n);
    expect(await accessTokenOwner(await signAccessToken(payload, { JWT_ACCESS_SECRET: 'y'.repeat(40) }, anHourAgo), env)).toBeNull();
    expect(await accessTokenOwner(await signAccessToken({ ...payload, sub: 'operator1' }, env), env)).toBeNull();
    expect(await accessTokenOwner('not.a.jwt', env)).toBeNull();
  });

  it('rejects garbage', async () => {
    expect(await verifyAccessToken('not.a.jwt', env)).toBeNull();
  });

  it('dev without a secret uses the insecure fallback; production without one throws', () => {
    expect(accessTokenSecret({ NODE_ENV: 'development' })).toBe('dev-insecure-jwt-secret-change-me');
    expect(() => accessTokenSecret({ NODE_ENV: 'production' })).toThrow(/JWT_ACCESS_SECRET/);
  });
});

it.each([['60', 60], ['invalid', 900], ['0s', 900]])('sets expected expiry for TTL %s', async (ttl, seconds) => {
  const now = new Date('2026-11-27T12:00:00Z');
  const claims = decodeJwt(await signAccessToken(payload, { ...env, ACCESS_TOKEN_TTL: ttl }, now));
  expect(claims.iat).toBe(now.getTime() / 1000);
  expect(claims.exp).toBe(now.getTime() / 1000 + seconds);
});

it('rejects signed tokens without a subject and treats missing permissions as empty', async () => {
  const signer = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
  const signClaims = (claims: JWTPayload) => new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('5m').sign(signer);
  await expect(verifyAccessToken(await signClaims({ username: 'fixture', roleCode: 'OPERATOR' }), env)).resolves.toBeNull();
  await expect(verifyAccessToken(await signClaims({ sub: '42', username: 'fixture', roleId: '3', roleCode: 'OPERATOR' }), env))
    .resolves.toMatchObject({ sub: '42', permissions: [] });
});

it('rejects a signed token without a catalog role and drops permissions outside the catalog', async () => {
  const signer = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
  const signClaims = (claims: JWTPayload) => new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('5m').sign(signer);
  const claims = { sub: '42', username: 'fixture', roleId: '3', roleCode: 'OPERATOR', permissions: ['tracking:view', 'devices:manage', 7] };
  for (const roleCode of [undefined, 'DISPATCHER', 5]) {
    await expect(verifyAccessToken(await signClaims({ ...claims, roleCode }), env)).resolves.toBeNull();
  }
  await expect(verifyAccessToken(await signClaims(claims), env)).resolves.toMatchObject({ permissions: ['tracking:view'] });
});
