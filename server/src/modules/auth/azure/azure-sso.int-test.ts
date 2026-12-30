import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SignJWT, exportJWK, generateKeyPair, type KeyLike } from 'jose';
import supertest from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../../../common/auth/password';
import { signAccessToken, verifyAccessToken } from '../../../common/auth/access-token';
import { bindDevice, deviceBody, mobileSignIn, TEST_PIN, testDevice, type TestDevice } from '../../../test/mobile-session';
import {
  bootHttpContext,
  createTestUsers,
  dropTestUsers,
  eventually,
  type HttpContext,
  type TestSql,
} from '../../../test/int-helpers';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { AZURE_AD_CONFIG, type AzureAdConfig } from './azure-ad.config';

const TENANT = process.env.AZURE_AD_TENANT_ID as string;
const CLIENT = process.env.AZURE_AD_CLIENT_ID as string;
const ISSUER = `https://login.microsoftonline.com/${TENANT}/v2.0`;
const KID = 'int-sso-key';
const PREFIX = 't5s_';
const EMAIL = `${PREFIX}sso@example.test`;
const OID = '77777777-6666-5555-4444-333333333333';
const PASSWORD = 'Test@12345';

let ctx: HttpContext;
let sql: TestSql;
let http: ReturnType<typeof supertest>;
let jwks: Server;
let key: KeyLike;
let rogue: KeyLike;

const signIdToken = (over: { oid?: string; email?: string; aud?: string; iss?: string; tid?: string; exp?: string; key?: KeyLike } = {}) =>
  new SignJWT({ oid: over.oid ?? OID, tid: over.tid ?? TENANT, preferred_username: over.email ?? EMAIL, name: 'SSO Tester' })
    .setProtectedHeader({ alg: 'RS256', kid: KID })
    .setIssuer(over.iss ?? ISSUER)
    .setAudience(over.aud ?? CLIENT)
    .setIssuedAt()
    .setExpirationTime(over.exp ?? '5m')
    .sign(over.key ?? key);

const azureLogin = (idToken: string) => http.post('/api/auth/azure').send({ idToken });
const passwordLogin = (username = `${PREFIX}sso`) => http.post('/api/auth/login').send({ username, password: PASSWORD });
const refreshCookieOf = (response: supertest.Response) => ([] as string[]).concat(response.headers['set-cookie'] ?? [])
  .find((cookie) => cookie.startsWith('refresh_token='))!.split(';')[0];
const refresh = (response: supertest.Response) => http.post('/api/auth/refresh').set('Cookie', refreshCookieOf(response));
const me = (response: supertest.Response) => http.get('/api/auth/me').set('Authorization', `Bearer ${response.body.accessToken}`);
const setSso = (id: string, admin: supertest.Response, ssoEnabled: boolean) => http.patch(`/api/users/${id}`)
  .set('Authorization', `Bearer ${admin.body.accessToken}`).send({ ssoEnabled });
const mobileRefresh = (response: supertest.Response) => http.post('/api/auth/refresh').set('x-refresh-token', response.body.refreshToken);
const pinLogin = async (deviceId: string, device: TestDevice, pin = TEST_PIN) => {
  const challenge = await http.post('/api/auth/pin/challenge').send({ deviceId });
  expect(challenge.status).toBe(200);
  return http.post('/api/auth/pin/login').send({ deviceId, challenge: challenge.body.challenge, signature: device.key.sign(challenge.body.challenge), pin });
};

const userRow = () =>
  sql`select "AzureObjectId", "FailedLoginCount", "LockedUntil", "LastLoginAt" from "Users"
      where "Username" = ${`${PREFIX}sso`}`.then(([r]) => r);

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  key = pair.privateKey;
  rogue = (await generateKeyPair('RS256')).privateKey;
  const publicJwk = { ...(await exportJWK(pair.publicKey)), kid: KID, alg: 'RS256', use: 'sig' };
  jwks = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ keys: [publicJwk] }));
  });
  await new Promise<void>((resolve) => jwks.listen(0, '127.0.0.1', resolve));

  ctx = await bootHttpContext();
  sql = ctx.sql;
  http = supertest(ctx.app.getHttpServer());
  ctx.app.get<AzureAdConfig>(AZURE_AD_CONFIG).jwksUri = `http://127.0.0.1:${(jwks.address() as AddressInfo).port}/keys`;
});

beforeEach(async () => {
  await createTestUsers(
    sql,
    [
      { username: `${PREFIX}sso`, role: 'OPERATOR', email: EMAIL, azureObjectId: OID },
      { username: `${PREFIX}other`, role: 'VIEWER', email: `${PREFIX}other@example.test` },
      { username: `${PREFIX}admin`, role: 'SUPER_ADMIN' },
    ],
    await hashPassword(PASSWORD),
  );
});

afterAll(async () => {
  await dropTestUsers(sql, [`${PREFIX}%`]);
  await ctx.close();
  await new Promise<void>((resolve) => jwks.close(() => resolve()));
});

describe('GET /api/auth/config', () => {
  it('reports SSO with the authority the SPA hands to MSAL', async () => {
    const r = await http.get('/api/auth/config');
    expect(r.body).toEqual({
      sso: { enabled: true, clientId: CLIENT, tenantId: TENANT, authority: `https://login.microsoftonline.com/${TENANT}` },
      passwordLogin: { enabled: true },
    });
  });
});

describe('POST /api/auth/azure', () => {
  it('refuses an email match until a manager links the Microsoft account', async () => {
    await sql`update "Users" set "AzureObjectId" = null, "SsoEnabled" = false where "Username" = ${`${PREFIX}sso`}`;
    const response = await azureLogin(await signIdToken());
    expect([response.status, response.body.code]).toEqual([403, 'SSO_DISABLED_FOR_USER']);
    expect((await userRow()).AzureObjectId).toBeNull();
    expect(response.body.accessToken).toBeUndefined();
    const admin = await passwordLogin(`${PREFIX}admin`);
    const local = await passwordLogin();
    expect((await setSso(local.body.user.id, admin, true)).body.code).toBe('SSO_ACCOUNT_NOT_LINKED');
  });

  it('a pre-linked Microsoft account receives tokens and a refresh cookie', async () => {
    const r = await azureLogin(await signIdToken());
    expect(r.status).toBe(200);
    expect(r.body.user).toMatchObject({ username: `${PREFIX}sso`, roleCode: 'OPERATOR' });
    expect(typeof r.body.accessToken).toBe('string');
    expect(([] as string[]).concat(r.headers['set-cookie']).some((c) => c.startsWith('refresh_token='))).toBe(true);
    const row = await userRow();
    expect(row.AzureObjectId).toBe(OID);
    expect(row.LastLoginAt).not.toBeNull();

    const audit = await eventually(async () => {
      const [found] = await sql`select "Result" from "AuditLogs" where "Action" = 'LOGIN_SSO'
                                and "ActorUsername" = ${`${PREFIX}sso`} order by "Id" desc limit 1`;
      return found;
    });
    expect(audit.Result).toBe(1);
  });

  it('an account linked with Microsoft sign-in turned on in the same request can sign in at once', async () => {
    await sql`update "Users" set "AzureObjectId" = null, "SsoEnabled" = false where "Username" = ${`${PREFIX}sso`}`;
    const admin = await passwordLogin(`${PREFIX}admin`);
    const id = (await passwordLogin()).body.user.id;
    const linked = await http.patch(`/api/users/${id}`).set('Authorization', `Bearer ${admin.body.accessToken}`)
      .send({ azureObjectId: OID, ssoEnabled: true });
    expect([linked.status, linked.body.azureLinked, linked.body.ssoEnabled]).toEqual([200, true, true]);
    expect((await azureLogin(await signIdToken())).status).toBe(200);
  });

  it('later logins match by oid, even after the email changed in Entra', async () => {
    await sql`update "Users" set "AzureObjectId" = ${OID} where "Username" = ${`${PREFIX}sso`}`;
    const r = await azureLogin(await signIdToken({ email: `${PREFIX}renamed@example.test` }));
    expect(r.status).toBe(200);
    expect(r.body.user.username).toBe(`${PREFIX}sso`);
  });

  it('no matching account ⇒ 401 SSO_ACCOUNT_NOT_FOUND naming the email, audited as LOGIN_SSO_DENIED', async () => {
    const r = await azureLogin(await signIdToken({ oid: '00000000-0000-4000-8000-00000000abcd', email: `${PREFIX}nobody@example.test` }));
    expect(r.status).toBe(401);
    expect(r.body.code).toBe('SSO_ACCOUNT_NOT_FOUND');
    expect(r.body.message).toContain(`${PREFIX}nobody@example.test`);
    const audit = await eventually(async () => {
      const [found] = await sql`select "Result" from "AuditLogs" where "Action" = 'LOGIN_SSO_DENIED'
                                and "ActorUsername" = ${`${PREFIX}nobody@example.test`} limit 1`;
      return found;
    });
    expect(audit.Result).toBe(2);
  });

  it('email matches an account already linked to another oid ⇒ 401, link unchanged', async () => {
    await sql`update "Users" set "AzureObjectId" = 'another-oid' where "Username" = ${`${PREFIX}sso`}`;
    const r = await azureLogin(await signIdToken());
    expect(r.status).toBe(401);
    expect(r.body.code).toBe('SSO_ACCOUNT_NOT_FOUND');
    expect((await userRow()).AzureObjectId).toBe('another-oid');
  });

  it('a suspended account ⇒ 401 ACCOUNT_DISABLED', async () => {
    await sql`update "Users" set "Status" = 2 where "Username" = ${`${PREFIX}sso`}`;
    const r = await azureLogin(await signIdToken());
    expect(r.status).toBe(401);
    expect(r.body.code).toBe('ACCOUNT_DISABLED');
  });

  it('an organization-only account cannot change a local password that was never set, and PASSWORD_NOT_SET does not count toward the lockout', async () => {
    await sql`update "Users" set "PasswordHash" = null where "Username" = ${`${PREFIX}sso`}`;
    const login = await azureLogin(await signIdToken());
    expect(login.status).toBe(200);

    const response = await http.post('/api/auth/change-password')
      .set('Authorization', `Bearer ${login.body.accessToken}`)
      .send({ oldPassword: PASSWORD, newPassword: 'New-password-for-fixture' });

    expect([response.status, response.body.code]).toEqual([400, 'PASSWORD_NOT_SET']);
    expect((await userRow()).FailedLoginCount).toBe(0);
  });

  it('an organization-only account reports hasPassword false', async () => {
    await sql`update "Users" set "PasswordHash" = null where "Username" = ${`${PREFIX}sso`}`;
    const res = await azureLogin(await signIdToken());
    expect(res.status).toBe(200);
    expect(res.body.user.hasPassword).toBe(false);
    const me = await http.get('/api/auth/me').set('Authorization', `Bearer ${res.body.accessToken}`);
    expect(me.body.hasPassword).toBe(false);
  });

  it('a password lockout does not block SSO, and SSO lifts it', async () => {
    await sql`update "Users" set "FailedLoginCount" = 3, "LockedUntil" = now() + interval '15 minutes'
              where "Username" = ${`${PREFIX}sso`}`;
    expect((await azureLogin(await signIdToken())).status).toBe(200);
    expect(await userRow()).toMatchObject({ FailedLoginCount: 0, LockedUntil: null });
  });

  it('forged / foreign / expired tokens ⇒ 401 SSO_TOKEN_INVALID without changing the Microsoft link', async () => {
    const bad = [
      await signIdToken({ key: rogue }),
      await signIdToken({ aud: 'https://graph.microsoft.com' }),
      await signIdToken({ iss: 'https://login.microsoftonline.com/other-tenant/v2.0' }),
      await signIdToken({ exp: '-5m' }),
      await signIdToken({ tid: '99999999-9999-4999-8999-999999999999' }),
    ];
    for (const token of bad) {
      const r = await azureLogin(token);
      expect(r.status).toBe(401);
      expect(r.body.code).toBe('SSO_TOKEN_INVALID');
    }
    expect((await userRow()).AzureObjectId).toBe(OID);
  });

  it('missing idToken ⇒ 400 VALIDATION_FAILED', async () => {
    expect((await http.post('/api/auth/azure').send({})).body.code).toBe('VALIDATION_FAILED');
  });

  it('password login keeps working next to SSO', async () => {
    expect((await http.post('/api/auth/login').send({ username: `${PREFIX}other`, password: PASSWORD })).status).toBe(200);
  });

  it('restricts per-user SSO changes to managers, keeps other accounts unchanged, and survives later profile edits', async () => {
    const admin = await passwordLogin(`${PREFIX}admin`);
    const local = await passwordLogin();
    const viewer = await passwordLogin(`${PREFIX}other`);
    const id = local.body.user.id;
    expect((await setSso(id, viewer, false)).status).toBe(403);
    expect((await http.patch(`/api/users/${id}`).set('Authorization', `Bearer ${admin.body.accessToken}`).send({ ssoEnabled: 'false' })).status).toBe(400);

    const settings = () => sql`select "Username", "Status", "SsoEnabled", "SsoVersion" from "Users"
      where "Username" in (${`${PREFIX}sso`}, ${`${PREFIX}other`}) order by "Username"`;
    expect(await settings()).toEqual([
      { Username: `${PREFIX}other`, Status: 1, SsoEnabled: false, SsoVersion: 1 },
      { Username: `${PREFIX}sso`, Status: 1, SsoEnabled: true, SsoVersion: 1 },
    ]);
    expect((await setSso(id, admin, false)).body.ssoEnabled).toBe(false);
    expect((await setSso(id, admin, false)).body.ssoEnabled).toBe(false);
    const edited = await http.patch(`/api/users/${id}`).set('Authorization', `Bearer ${admin.body.accessToken}`).send({ phone: '0812345678' });
    expect(edited.body).toMatchObject({ ssoEnabled: false, phone: '0812345678' });
    expect(await settings()).toEqual([
      { Username: `${PREFIX}other`, Status: 1, SsoEnabled: false, SsoVersion: 1 },
      { Username: `${PREFIX}sso`, Status: 1, SsoEnabled: false, SsoVersion: 2 },
    ]);
    const list = await http.get('/api/users').query({ q: `${PREFIX}sso` }).set('Authorization', `Bearer ${admin.body.accessToken}`);
    expect(list.body.data).toEqual(expect.arrayContaining([expect.objectContaining({ id, ssoEnabled: false })]));
    expect((await me(viewer)).status).toBe(200);
    expect((await me(local)).status).toBe(200);
    expect((await setSso(id, admin, true)).body.ssoEnabled).toBe(true);
    expect((await setSso(id, admin, true)).body.ssoEnabled).toBe(true);
    expect(await settings()).toEqual([
      { Username: `${PREFIX}other`, Status: 1, SsoEnabled: false, SsoVersion: 1 },
      { Username: `${PREFIX}sso`, Status: 1, SsoEnabled: true, SsoVersion: 2 },
    ]);
  });

  it('disabling SSO revokes SSO access and refresh tokens while password sessions continue, even after re-enabling', async () => {
    const admin = await passwordLogin(`${PREFIX}admin`);
    const legacy = await passwordLogin();
    const legacyPayload = (await verifyAccessToken(legacy.body.accessToken))!;
    delete legacyPayload.ssoVersion;
    legacy.body.accessToken = await signAccessToken(legacyPayload);
    await sql`update "RefreshTokens" set "SsoVersion" = 0 where "UserId" = ${legacy.body.user.id}`;
    const local = await passwordLogin();
    const originalSso = await azureLogin(await signIdToken());
    const rotatedSso = await refresh(originalSso);
    expect([admin.status, local.status, originalSso.status, rotatedSso.status]).toEqual([200, 200, 200, 200]);
    expect((await me(legacy)).status).toBe(200);

    const id = local.body.user.id;
    const disabled = await setSso(id, admin, false);
    expect(disabled.status).toBe(200);
    expect(disabled.body).toMatchObject({ ssoEnabled: false, azureLinked: true });
    expect((await userRow()).AzureObjectId).toBe(OID);
    expect((await azureLogin(await signIdToken())).body.code).toBe('SSO_DISABLED_FOR_USER');
    expect((await me(originalSso)).body.code).toBe('SSO_SESSION_REVOKED');
    expect((await me(rotatedSso)).status).toBe(401);
    expect((await refresh(rotatedSso)).status).toBe(401);
    expect((await me(legacy)).status).toBe(401);
    expect((await refresh(legacy)).status).toBe(401);
    expect((await me(local)).status).toBe(200);
    expect((await refresh(local)).status).toBe(200);

    const freshLocal = await passwordLogin();
    expect(freshLocal.status).toBe(200);
    expect((await setSso(id, admin, true)).body.ssoEnabled).toBe(true);
    expect((await me(originalSso)).body.code).toBe('SSO_SESSION_REVOKED');
    expect((await me(rotatedSso)).body.code).toBe('SSO_SESSION_REVOKED');
    expect((await refresh(originalSso)).body.code).toBe('REFRESH_INVALID');
    expect((await refresh(rotatedSso)).body.code).toBe('REFRESH_INVALID');
    expect((await me(legacy)).status).toBe(401);
    expect((await refresh(legacy)).status).toBe(401);
    expect((await refresh(freshLocal)).status).toBe(200);
    const freshSso = await azureLogin(await signIdToken());
    expect(freshSso.status).toBe(200);
    expect((await verifyAccessToken(freshSso.body.accessToken))?.ssoVersion).toBe(2);
    expect((await me(freshSso)).status).toBe(200);
    expect((await refresh(freshSso)).status).toBe(200);
  });

  it('moving the account to another Microsoft account ends the sessions of the previous one', async () => {
    const newOid = '99999999-6666-5555-4444-333333333333';
    const admin = await passwordLogin(`${PREFIX}admin`);
    const local = await passwordLogin();
    const previous = await azureLogin(await signIdToken());
    const link = (azureObjectId: string) => http.patch(`/api/users/${local.body.user.id}`)
      .set('Authorization', `Bearer ${admin.body.accessToken}`).send({ azureObjectId });
    const revoked = vi.spyOn(ctx.app.get(RealtimeGateway), 'revokeUserSessions');
    try {
      expect((await link(newOid)).status).toBe(200);
      expect(revoked.mock.calls).toEqual([[BigInt(local.body.user.id), {
        scope: 'account', reason: 'ผู้ดูแลเปลี่ยนบัญชี Microsoft ของบัญชีนี้', code: 'sso-disabled', ssoVersion: 1,
      }]]);
      expect((await me(previous)).body.code).toBe('SSO_SESSION_REVOKED');
      expect((await refresh(previous)).body.code).toBe('REFRESH_INVALID');
      expect((await me(local)).status).toBe(200);

      const current = await azureLogin(await signIdToken({ oid: newOid }));
      expect(current.status).toBe(200);
      expect((await link(newOid)).status).toBe(200);
      expect(revoked).toHaveBeenCalledOnce();
      expect((await me(current)).status).toBe(200);
      expect((await refresh(current)).status).toBe(200);
    } finally {
      revoked.mockRestore();
    }
  });

  it('blocks SSO by email before linking and invalidates outstanding mobile SSO binding tickets', async () => {
    await sql`update "Users" set "AzureObjectId" = null, "SsoEnabled" = false where "Username" = ${`${PREFIX}sso`}`;
    const admin = await passwordLogin(`${PREFIX}admin`);
    const local = await passwordLogin();
    const id = local.body.user.id;
    expect((await setSso(id, admin, false)).status).toBe(200);
    expect((await azureLogin(await signIdToken())).body.code).toBe('SSO_DISABLED_FOR_USER');
    expect((await userRow()).AzureObjectId).toBeNull();
    expect((await setSso(id, admin, true)).body.code).toBe('SSO_ACCOUNT_NOT_LINKED');
    await sql`update "Users" set "AzureObjectId" = ${OID} where "Id" = ${id}`;
    expect((await setSso(id, admin, true)).status).toBe(200);
    await sql`update "Users" set "RoleId" = (select "Id" from "Roles" where "Code" = 'TEAM_LEADER') where "Id" = ${id}`;

    const ssoDevice = testDevice();
    const ssoLogin = await http.post('/api/auth/azure').send({ idToken: await signIdToken(), device: deviceBody(ssoDevice) });
    const bound = await bindDevice(http, ssoLogin.body.bindingTicket, ssoDevice);
    expect(bound.status).toBe(200);
    const device = testDevice();
    const ticket = await http.post('/api/auth/azure').send({ idToken: await signIdToken(), device: deviceBody(device) });
    expect(ticket.status).toBe(200);
    expect((await setSso(id, admin, false)).status).toBe(200);
    expect((await bindDevice(http, ticket.body.bindingTicket, device)).body.code).toBe('BINDING_TICKET_INVALID');
    expect((await me(bound)).status).toBe(401);
    expect((await http.post('/api/auth/refresh').send({ refreshToken: bound.body.refreshToken })).status).toBe(401);
    expect((await setSso(id, admin, true)).status).toBe(200);
    expect((await bindDevice(http, ticket.body.bindingTicket, device)).body.code).toBe('BINDING_TICKET_INVALID');
    expect((await me(bound)).status).toBe(401);
    expect((await http.post('/api/auth/refresh').send({ refreshToken: bound.body.refreshToken })).status).toBe(401);
    expect((await setSso(id, admin, false)).status).toBe(200);
    const passwordTicket = await http.post('/api/auth/login').send({ username: `${PREFIX}sso`, password: PASSWORD, device: deviceBody(device) });
    expect(passwordTicket.status).toBe(200);
    expect((await bindDevice(http, passwordTicket.body.bindingTicket, device)).status).toBe(200);
  });

  it('a team leader signing in from the app gets a binding ticket and no tokens', async () => {
    await sql`update "Users" set "RoleId" = (select "Id" from "Roles" where "Code" = 'TEAM_LEADER') where "Username" = ${`${PREFIX}sso`}`;
    const installationId = '0b8f2c34-6a1e-4c2d-9f00-5f3a7d1e2b44';
    const r = await http.post('/api/auth/azure').send({ idToken: await signIdToken(), device: { installationId, platform: 2 } });

    expect(r.status).toBe(200);
    expect(typeof r.body.bindingTicket).toBe('string');
    expect(r.body.expiresIn).toBe(600);
    expect(r.body.refreshToken).toBeUndefined();
    expect(r.body.accessToken).toBeUndefined();
    expect(([] as string[]).concat(r.headers['set-cookie'] ?? []).some((c) => c.startsWith('refresh_token='))).toBe(false);
  });

  it('disabling SSO preserves the mobile password and PIN sessions, device keys, and new local logins', async () => {
    const admin = await passwordLogin(`${PREFIX}admin`);
    await sql`update "Users" set "RoleId" = (select "Id" from "Roles" where "Code" = 'TEAM_LEADER') where "Username" = ${`${PREFIX}sso`}`;
    const localDevice = testDevice();
    const password = await mobileSignIn(http, `${PREFIX}sso`, PASSWORD, localDevice);
    expect(password.status).toBe(200);
    const id = password.body.user.id;

    const ssoDevice = testDevice();
    const ticket = await http.post('/api/auth/azure').send({ idToken: await signIdToken(), device: deviceBody(ssoDevice) });
    const sso = await bindDevice(http, ticket.body.bindingTicket, ssoDevice);
    expect(sso.status).toBe(200);
    const pin = await pinLogin(sso.body.device.id, ssoDevice);
    expect(pin.status).toBe(200);

    const pendingPassword = await http.post('/api/auth/login').send({ username: `${PREFIX}sso`, password: PASSWORD, device: deviceBody(localDevice) });
    expect(pendingPassword.status).toBe(200);
    const credentials = () => sql`select "Status", "PasswordHash", "PinHash" from "Users" where "Id" = ${id}`;
    const devices = () => sql`select "Id", "IsRevoked", "BoundAt", "PublicKey", "RecoveryPublicKey" from "UserDevices" where "UserId" = ${id} order by "Id"`;
    const beforeCredentials = await credentials();
    const beforeDevices = await devices();
    expect((await setSso(id, admin, false)).body.ssoEnabled).toBe(false);
    expect(await credentials()).toEqual(beforeCredentials);
    expect(await devices()).toEqual(beforeDevices);

    expect((await me(sso)).body.code).toBe('SSO_SESSION_REVOKED');
    expect((await mobileRefresh(sso)).body.code).toBe('REFRESH_INVALID');
    for (const local of [password, pin]) {
      expect((await verifyAccessToken(local.body.accessToken))?.ssoVersion).toBeNull();
      expect((await me(local)).status).toBe(200);
      const rotated = await mobileRefresh(local);
      expect(rotated.status).toBe(200);
      expect((await me(rotated)).status).toBe(200);
    }

    expect((await pinLogin(sso.body.device.id, ssoDevice, '999999')).body.code).toBe('PIN_INVALID');
    const freshPin = await pinLogin(sso.body.device.id, ssoDevice);
    expect(freshPin.status).toBe(200);
    expect((await mobileRefresh(freshPin)).status).toBe(200);
    expect((await bindDevice(http, pendingPassword.body.bindingTicket, localDevice)).status).toBe(200);
    const freshPassword = await mobileSignIn(http, `${PREFIX}sso`, PASSWORD, localDevice);
    expect(freshPassword.status).toBe(200);
    expect((await mobileRefresh(freshPassword)).status).toBe(200);
    expect((await http.post('/api/auth/azure').send({ idToken: await signIdToken(), device: deviceBody(ssoDevice) })).body.code).toBe('SSO_DISABLED_FOR_USER');
  });

  it('a mobile account without a password can still sign in with its previously bound PIN after SSO is disabled', async () => {
    const admin = await passwordLogin(`${PREFIX}admin`);
    await sql`update "Users" set "PasswordHash" = null, "RoleId" = (select "Id" from "Roles" where "Code" = 'TEAM_LEADER') where "Username" = ${`${PREFIX}sso`}`;
    const device = testDevice();
    const ticket = await http.post('/api/auth/azure').send({ idToken: await signIdToken(), device: deviceBody(device) });
    const sso = await bindDevice(http, ticket.body.bindingTicket, device);
    expect(sso.status).toBe(200);
    expect((await setSso(sso.body.user.id, admin, false)).body.ssoEnabled).toBe(false);
    expect((await me(sso)).status).toBe(401);
    const pin = await pinLogin(sso.body.device.id, device);
    expect(pin.status).toBe(200);
    expect((await me(pin)).status).toBe(200);
    expect((await http.post('/api/auth/login').send({ username: `${PREFIX}sso`, password: PASSWORD, device: deviceBody(device) })).body.code).toBe('INVALID_CREDENTIALS');
  });

  it('another role signing in from the app ⇒ 403 MOBILE_ROLE_NOT_ALLOWED, audited as LOGIN_SSO_DENIED', async () => {
    const [{ last }] = await sql`select coalesce(max("Id"), 0) as last from "AuditLogs"`;
    const r = await http.post('/api/auth/azure').send({
      idToken: await signIdToken(),
      device: { installationId: '1c9a3d45-7b2f-4d3e-a011-6a4b8e2f3c55', platform: 1 },
    });

    expect(r.status).toBe(403);
    expect(r.body.code).toBe('MOBILE_ROLE_NOT_ALLOWED');
    const row = await eventually(async () => {
      const [audit] = await sql`
        select "Changes" from "AuditLogs"
        where "Id" > ${last} and "Action" = 'LOGIN_SSO_DENIED' and "ActorUsername" = ${`${PREFIX}sso`}
        order by "Id" desc limit 1`;
      return audit;
    });
    expect((row.Changes as { reason: string }).reason).toBe('mobile-role');
  });
});
