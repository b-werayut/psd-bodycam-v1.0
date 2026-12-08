import { generateKeyPairSync } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FcmPushProvider, isInvalidTokenError, signJwt } from './fcm.push.provider';
import { MockPushProvider } from './mock.push.provider';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const env = { FCM_PROJECT_ID: 'bodycam-mobile', FCM_CLIENT_EMAIL: 'svc@bodycam-mobile.iam.gserviceaccount.com', FCM_PRIVATE_KEY: pem };
const message = { title: 'ใบงานใหม่ของทีม', body: 'WO-1 · งาน', data: { type: 'team-job-created', workOrderId: '1' } };

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;

const tokenResponse = () => new Response(JSON.stringify({ access_token: 'oauth-token', expires_in: 3600 }), { status: 200 });

const fcmErrorCode = (errorCode: string) => ({ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode });
const badRequest = (field: string) => ({
  '@type': 'type.googleapis.com/google.rpc.BadRequest',
  fieldViolations: [{ field, description: 'Invalid value' }],
});
const fcmError = (code: number, status: string, text: string, details: object[]) =>
  new Response(JSON.stringify({ error: { code, message: text, status, details } }), { status: code });

function stubFetch(send: (token: string) => Response) {
  const calls: { url: string; body: string }[] = [];
  const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const body = String(init?.body ?? '');
    calls.push({ url: String(url), body });
    if (String(url).startsWith('https://oauth2.googleapis.com/token')) return tokenResponse();
    return send((JSON.parse(body) as { message: { token: string } }).message.token);
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('signJwt', () => {
  const NOW = Date.UTC(2026, 11, 2, 10, 0, 0);

  it('signs JWT with firebase scope', () => {
    const [header, claims, signature] = signJwt(env.FCM_CLIENT_EMAIL, pem, NOW).split('.');
    expect(decode(header)).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(decode(claims)).toEqual({
      iss: env.FCM_CLIENT_EMAIL,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: Math.floor(NOW / 1000),
      exp: Math.floor(NOW / 1000) + 3600,
    });
    expect(signature.length).toBeGreaterThan(100);
    expect(signJwt(env.FCM_CLIENT_EMAIL, pem, NOW)).not.toMatch(/[+/=]/);
  });
});

describe('FcmPushProvider', () => {
  it('rejects a non-string OAuth token before sending a push', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ access_token: 123, expires_in: 3600 }));
    vi.stubGlobal('fetch', fetch);

    await expect(new FcmPushProvider(env).send(['t1'], message)).rejects.toThrow(/access_token/);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('rejects a zero OAuth token lifetime before sending a push', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ access_token: 'oauth-token', expires_in: 0 }));
    vi.stubGlobal('fetch', fetch);

    await expect(new FcmPushProvider(env).send(['t1'], message)).rejects.toThrow('FCM returned an invalid expires_in');
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('sends one message per token with high priority and reuses the access token', async () => {
    const calls = stubFetch(() => new Response('{}', { status: 200 }));
    const provider = new FcmPushProvider(env);

    expect(await provider.send(['t1', 't2'], message)).toEqual({ sent: 2, failed: 0, invalidTokens: [] });
    await provider.send(['t3'], message);

    const sends = calls.filter((c) => c.url.includes('fcm.googleapis.com'));
    expect(calls.filter((c) => c.url.includes('oauth2')).length).toBe(1);
    expect(sends[0].url).toBe('https://fcm.googleapis.com/v1/projects/bodycam-mobile/messages:send');
    expect(JSON.parse(sends[0].body)).toEqual({
      message: {
        token: 't1',
        notification: { title: message.title, body: message.body },
        data: message.data,
        android: { priority: 'high' },
        apns: { headers: { 'apns-priority': '10' } },
      },
    });
  });

  it('invalid token is reported', async () => {
    stubFetch((token) =>
      token === 'gone'
        ? fcmError(404, 'NOT_FOUND', 'Requested entity was not found.', [fcmErrorCode('UNREGISTERED')])
        : token === 'bad'
          ? fcmError(400, 'INVALID_ARGUMENT', 'The registration token is not a valid FCM registration token', [fcmErrorCode('INVALID_ARGUMENT')])
          : token === 'bad-field'
            ? fcmError(400, 'INVALID_ARGUMENT', 'Request contains an invalid argument.', [
                fcmErrorCode('INVALID_ARGUMENT'),
                badRequest('message.token'),
              ])
            : new Response('{}', { status: 200 }),
    );
    expect(await new FcmPushProvider(env).send(['ok', 'gone', 'bad', 'bad-field'], message)).toEqual({
      sent: 1,
      failed: 3,
      invalidTokens: ['gone', 'bad', 'bad-field'],
    });
  });

  it('payload or project errors are failures and keep the token', async () => {
    stubFetch((token) =>
      token === 'payload'
        ? fcmError(400, 'INVALID_ARGUMENT', 'Invalid value at message.data[0].value', [
            fcmErrorCode('INVALID_ARGUMENT'),
            badRequest('message.data[0].value'),
          ])
        : token === 'project'
          ? fcmError(404, 'NOT_FOUND', 'Requested entity was not found.', [])
          : token === 'sender'
            ? fcmError(403, 'PERMISSION_DENIED', 'SenderId mismatch', [fcmErrorCode('SENDER_ID_MISMATCH')])
            : new Response('Not Found', { status: 404 }),
    );
    expect(await new FcmPushProvider(env).send(['payload', 'project', 'sender', 'html'], message)).toEqual({
      sent: 0,
      failed: 4,
      invalidTokens: [],
    });
  });

  it('5xx is a failure not invalid', async () => {
    stubFetch(() => new Response('unavailable', { status: 503 }));
    expect(await new FcmPushProvider(env).send(['t1'], message)).toEqual({ sent: 0, failed: 1, invalidTokens: [] });
  });

  it('no tokens sends nothing', async () => {
    const calls = stubFetch(() => new Response('{}', { status: 200 }));
    expect(await new FcmPushProvider(env).send([], message)).toEqual({ sent: 0, failed: 0, invalidTokens: [] });
    expect(calls).toEqual([]);
  });
});

describe('MockPushProvider', () => {
  it('counts every normal token as sent', async () => {
    expect(await new MockPushProvider().send(['t1', 't2'], message)).toEqual({ sent: 2, failed: 0, invalidTokens: [] });
  });

  it('a token containing invalid is reported invalid', async () => {
    expect(await new MockPushProvider().send(['ok', 'invalid-9'], message)).toEqual({ sent: 1, failed: 1, invalidTokens: ['invalid-9'] });
  });
});

describe('FCM failure handling', () => {
  it('reports a transport failure that rejects with a non-Error value as a failure', async () => {
    stubFetch((token) => {
      if (token === 'offline') throw 'socket hang up';
      return new Response('{}');
    });
    await expect(new FcmPushProvider(env).send(['offline', 'ok'], message)).resolves.toEqual({
      sent: 1, failed: 1, invalidTokens: [],
    });
  });

  it('reports a transport failure without invalidating tokens that can be retried', async () => {
    stubFetch((token) => {
      if (token === 'offline') throw new Error('network unavailable');
      return new Response('{}');
    });
    await expect(new FcmPushProvider({ ...env, FCM_TIMEOUT_MS: '500' }).send(['offline', 'ok'], message)).resolves.toEqual({
      sent: 1, failed: 1, invalidTokens: [],
    });
  });

  it.each([
    [() => new Response('unavailable', { status: 503 }), 'FCM access token request failed (503)'],
    [() => Response.json({}), 'FCM did not return an access_token'],
  ])('does not send notifications when authentication fails', async (response, error) => {
    const fetch = vi.fn().mockImplementation(response);
    vi.stubGlobal('fetch', fetch);
    await expect(new FcmPushProvider({ ...env, FCM_TIMEOUT_MS: '0' }).send(['t1'], message)).rejects.toThrow(error);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('caches an access token if the provider omits expires_in', async () => {
    const fetch = vi.fn().mockImplementation((url: string) =>
      url.includes('oauth2') ? Response.json({ access_token: 'fixture-token' }) : new Response('{}'),
    );
    vi.stubGlobal('fetch', fetch);
    const provider = new FcmPushProvider(env);
    await provider.send(['t1'], message);
    await provider.send(['t2'], message);
    expect(fetch.mock.calls.map(([url]) => url.includes('oauth2'))).toEqual([true, false, false]);
  });

  it.each([
    null,
    { error: 'non-object error' },
    { error: {} },
    { error: { details: [fcmErrorCode('INVALID_ARGUMENT'), { '@type': 'type.googleapis.com/google.rpc.BadRequest' }] } },
  ])('does not revoke a token when a response lacks a token-specific error', (body) => {
    expect(isInvalidTokenError(JSON.stringify(body))).toBe(false);
  });
});
