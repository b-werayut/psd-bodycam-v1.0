import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiveStreamProvider } from './live-stream.provider';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
function provider() {
  vi.stubEnv('DSS_DRIVER', 'dss');
  vi.stubEnv('DSS_BASE_URL', 'https://dss.test');
  vi.stubEnv('DSS_API_KEY', 'test-api-key-long-enough-for-signing');
  vi.stubEnv('STREAM_ALLOWED_HOSTS', 'media.test');
  return new LiveStreamProvider();
}
describe('LiveStreamProvider', () => {
  it('requests the vendor channel with a fresh DSS JWT and validates the returned media host', async () => {
    const p = provider();
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 1000, data: { video_url: 'https://media.test/live/index.m3u8' } })));
    vi.stubGlobal('fetch', fetcher);
    expect(await p.requestLive('vendor-42', 1)).toEqual({ vendorUrl: 'https://media.test/live/index.m3u8', vendorSessionId: 'vendor-42$1$0$0' });
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('https://dss.test/api/v1/stream');
    expect(init.headers.Authorization).toMatch(/^Bearer ey/);
    expect(JSON.parse(init.body)).toEqual({ User: 'true', deviceCode: 'vendor-42', channelId: 'vendor-42$1$0$0' });
  });
  it('refuses unlisted hosts, credentials and non-http media URLs', () => {
    const p = provider();
    for (const url of ['https://other.test/a', 'https://user:pass@media.test/a', 'file:///a', 'https://media.test.evil/a']) expect(() => p.assertAllowed(url)).toThrow();
    expect(() => p.assertAllowed('https://media.test/a')).not.toThrow();
  });
  it('checks each redirect before issuing the next media request', async () => {
    const p = provider();
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/secret' } }));
    vi.stubGlobal('fetch', fetcher);
    await expect(p.fetchMedia('https://media.test/a')).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][1].redirect).toBe('manual');
  });
  it('reads binary media without forwarding DSS credentials', async () => {
    const p = provider();
    const fetcher = vi.fn().mockResolvedValue(new Response(new Uint8Array([0, 1, 255]), { headers: { 'Content-Type': 'video/mp2t' } }));
    vi.stubGlobal('fetch', fetcher);
    const result = await p.fetchMedia('https://media.test/a.ts');
    expect(result.body).toEqual(Buffer.from([0, 1, 255]));
    expect(fetcher.mock.calls[0][1].headers).not.toHaveProperty('Authorization');
  });
});

it('follows at most three redirects and forwards the requested byte range', async () => {
  const p = provider();
  const fetcher = vi.fn<(url: string) => Promise<Response>>().mockImplementation(async () => new Response(null, {
    status: 302,
    headers: { Location: '/next.ts' },
  }));
  vi.stubGlobal('fetch', fetcher);

  await expect(p.fetchMedia('https://media.test/a.ts', 'bytes=0-10')).rejects.toThrow('Invalid DSS media redirect');
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    'https://media.test/a.ts', 'https://media.test/next.ts', 'https://media.test/next.ts', 'https://media.test/next.ts',
  ]);
  expect(fetcher).toHaveBeenLastCalledWith('https://media.test/next.ts', expect.objectContaining({
    headers: { Range: 'bytes=0-10' },
  }));
});

it('rejects oversized playlists using the header or the received bytes', async () => {
  const p = provider();
  const limit = 2 * 1024 * 1024;
  const fetcher = vi.fn()
    .mockResolvedValueOnce(new Response(null, { headers: { 'Content-Length': String(limit + 1) } }))
    .mockResolvedValueOnce(new Response(new Uint8Array(limit + 1), { headers: { 'Content-Type': 'application/vnd.apple.mpegurl' } }));
  vi.stubGlobal('fetch', fetcher);

  await expect(p.fetchMedia('https://media.test/a.m3u8')).rejects.toThrow('DSS media is too large');
  await expect(p.fetchMedia('https://media.test/live')).rejects.toThrow('DSS media is too large');
});

it('rejects vendor failures and accepts empty successful responses', async () => {
  const p = provider();
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(new Response('unavailable', { status: 502 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 })));

  await expect(p.fetchMedia('https://media.test/a.ts')).rejects.toThrow('DSS media returned HTTP 502');
  await expect(p.fetchMedia('https://media.test/a.ts')).resolves.toMatchObject({
    status: 204, contentType: 'application/octet-stream', body: Buffer.alloc(0),
  });
});

it('uses the configured endpoint and reports vendor errors at the live-stream boundary', async () => {
  const p = provider();
  vi.stubEnv('STREAM_API_URL', ' https://dss.test/custom-live ');
  const fetcher = vi.fn()
    .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ code: 1000, data: {} })));
  vi.stubGlobal('fetch', fetcher);

  await expect(p.requestLive('vendor-42', 1)).rejects.toThrow('DSS stream request returned HTTP 503');
  await expect(p.requestLive('vendor-42', 1)).rejects.toThrow('DSS did not return a live stream');
  expect(fetcher).toHaveBeenLastCalledWith('https://dss.test/custom-live', expect.any(Object));

  vi.stubEnv('DSS_DRIVER', 'mock');
  await expect(p.requestLive('vendor-42', 1)).rejects.toThrow('Live streaming requires DSS_DRIVER=dss');
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('rejects a media redirect without a location and cancels its body', async () => {
  const p = provider();
  const response = new Response('missing location', { status: 302 });
  const cancel = vi.spyOn(response.body!, 'cancel');
  const fetcher = vi.fn().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetcher);

  await expect(p.fetchMedia('https://media.test/a.ts')).rejects.toThrow('Invalid DSS media redirect');
  expect(cancel).toHaveBeenCalledOnce();
  expect(fetcher).toHaveBeenCalledOnce();
});

it('cancels the body of media whose declared size is over the limit without reading it', async () => {
  const p = provider();
  const response = new Response('declared too large', {
    headers: { 'Content-Type': 'video/mp2t', 'Content-Length': String(32 * 1024 * 1024 + 1) },
  });
  const cancel = vi.spyOn(response.body!, 'cancel');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));

  await expect(p.fetchMedia('https://media.test/a.ts')).rejects.toThrow('DSS media is too large');
  expect(cancel).toHaveBeenCalledOnce();
});
