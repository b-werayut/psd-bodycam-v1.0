import { generateKeyPairSync } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FcmPushProvider, signJwt } from './fcm.push.provider';
import { MockPushProvider } from './mock.push.provider';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const env = { FCM_PROJECT_ID: 'bodycam-mobile', FCM_CLIENT_EMAIL: 'svc@bodycam-mobile.iam.gserviceaccount.com', FCM_PRIVATE_KEY: pem };
const message = { title: 'ใบงานใหม่ของทีม', body: 'WO-1 · งาน', data: { type: 'team-job-created', workOrderId: '1' } };

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;

const tokenResponse = () => new Response(JSON.stringify({ access_token: 'oauth-token', expires_in: 3600 }), { status: 200 });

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
        ? new Response('{"error":{"status":"NOT_FOUND"}}', { status: 404 })
        : token === 'bad'
          ? new Response('{"error":{"status":"INVALID_ARGUMENT"}}', { status: 400 })
          : new Response('{}', { status: 200 }),
    );
    expect(await new FcmPushProvider(env).send(['ok', 'gone', 'bad'], message)).toEqual({
      sent: 1,
      failed: 2,
      invalidTokens: ['gone', 'bad'],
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
