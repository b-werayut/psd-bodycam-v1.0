import { decodeProtectedHeader } from 'jose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyDssBearer } from '../../test/dss-token';
import { dssAuthorizationHeader, dssRequest } from './dss-auth';

const KEY = 'test-key-test-key-test-key-test-key';
const OTHER_KEY = 'another-key-of-at-least-32-characters!';

describe('dssAuthorizationHeader', () => {
  it('is `Bearer <JWT>` signed with the key (HS256), aud psd-bwc-dss-services, iss bwc-nest', async () => {
    const header = await dssAuthorizationHeader(KEY);
    const payload = await verifyDssBearer(header, KEY);
    expect(payload.aud).toBe('psd-bwc-dss-services');
    expect(payload.iss).toBe('bwc-nest');
    expect(decodeProtectedHeader(header.slice('Bearer '.length))).toEqual({ alg: 'HS256', typ: 'JWT' });
  });

  it('lives 60 seconds from signing', async () => {
    const now = Date.parse('2026-11-11T03:00:00.400Z');
    const header = await dssAuthorizationHeader(KEY, now);
    const [, token] = header.split(' ');
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    const iat = Math.floor(Date.parse('2026-11-11T03:00:00Z') / 1000);
    expect(claims.iat).toBe(iat);
    expect(claims.exp).toBe(iat + 60);
  });

  it('never sends the key itself, and another key cannot verify it', async () => {
    const header = await dssAuthorizationHeader(KEY);
    expect(header).not.toContain(KEY);
    await expect(verifyDssBearer(header, OTHER_KEY)).rejects.toThrow(/signature/);
  });
});

describe('dssRequest', () => {
  const url = 'https://dss.example.test/api/status?internal=1';

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('aborts a hung request and reports the endpoint without its query string', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('transport interrupted')), { once: true });
    }));
    vi.stubGlobal('fetch', fetch);

    const request = dssRequest(url, { method: 'GET' }, 250);
    const error = expect(request).rejects.toThrow('DSS at https://dss.example.test/api/status did not respond within 250 ms');
    await vi.advanceTimersByTimeAsync(250);
    await error;
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it('recognizes AbortError from fetch and clears its timeout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('aborted', 'AbortError')));

    await expect(dssRequest(url, {}, 500)).rejects.toThrow('did not respond within 500 ms');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the original network error as the cause for diagnostics', async () => {
    const failure = Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(failure));

    await expect(dssRequest(url, {}, 500)).rejects.toMatchObject({
      message: expect.stringContaining('ECONNREFUSED'), cause: failure,
    });
  });
});
