import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { collectSegments, defaultMediaDeps } from './evidence-media';
import { ExportFailure } from './evidence-export-failure';

beforeEach(() => {
  vi.stubEnv('STREAM_ALLOWED_HOSTS', 'camera.test');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function slowMediaResponse(delayMs: number) {
  vi.useFakeTimers();
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('Timed out', 'TimeoutError')), ms);
    return controller.signal;
  });
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const signal = init.signal!;
    return new Response(new ReadableStream({
      start(stream) {
        const abort = () => stream.error(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
        setTimeout(() => {
          signal.removeEventListener('abort', abort);
          if (!signal.aborted) {
            stream.enqueue(new TextEncoder().encode('complete segment'));
            stream.close();
          }
        }, delayMs);
      },
    }), { headers: { 'content-type': 'video/mp2t' } });
  });
}

describe('evidence media HTTP timeout', () => {
  it('allows a segment to finish within the DSS gateway 60-second read window', async () => {
    slowMediaResponse(45_000);
    const result = defaultMediaDeps.fetchBytes('https://camera.test/last.ts', new AbortController().signal);
    const assertion = expect(result).resolves.toEqual(Buffer.from('complete segment'));

    await Promise.all([assertion, vi.advanceTimersByTimeAsync(45_000)]);
  });

  it('still stops a stalled segment instead of waiting indefinitely', async () => {
    slowMediaResponse(120_000);
    const result = defaultMediaDeps.fetchBytes('https://camera.test/last.ts', new AbortController().signal);
    const assertion = expect(result).rejects.toMatchObject({ name: 'TimeoutError' });

    await Promise.all([assertion, vi.advanceTimersByTimeAsync(90_000)]);
  });

  it('cancels immediately when the export is cancelled', async () => {
    slowMediaResponse(45_000);
    const controller = new AbortController();
    const result = defaultMediaDeps.fetchBytes('https://camera.test/last.ts', controller.signal);
    const assertion = expect(result).rejects.toThrow('export cancelled');
    await vi.advanceTimersByTimeAsync(1000);

    controller.abort(new Error('export cancelled'));

    await assertion;
  });
});

describe('evidence media redirects', () => {
  const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

  it('a redirect to a host that is not allowed fails and that host is never fetched', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(redirect('http://169.254.169.254/latest/meta-data'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      defaultMediaDeps.fetchBytes('https://camera.test/last.ts', new AbortController().signal),
    ).rejects.toThrow(/host is not allowed/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
  });

  it('a same-host redirect still works', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirect('/moved/list.m3u8'))
      .mockResolvedValueOnce(new Response('#EXTM3U', { headers: { 'content-type': 'application/vnd.apple.mpegurl' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await defaultMediaDeps.fetchText('https://camera.test/list.m3u8', new AbortController().signal);

    expect(result.body).toBe('#EXTM3U');
    expect(fetchMock.mock.calls[1][0]).toBe('https://camera.test/moved/list.m3u8');
  });

  it('cancels the body of a redirect before following it, even when cancelling fails', async () => {
    const moved = new Response('moved', { status: 302, headers: { location: '/moved/list.m3u8' } });
    const cancel = vi.spyOn(moved.body!, 'cancel');
    const lockedBody = {
      status: 302,
      headers: new Headers({ location: '/final/list.m3u8' }),
      body: { cancel: () => Promise.reject(new TypeError('stream is locked')) },
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(moved)
      .mockResolvedValueOnce(lockedBody)
      .mockResolvedValueOnce(new Response('#EXTM3U', { headers: { 'content-type': 'application/vnd.apple.mpegurl' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await defaultMediaDeps.fetchText('https://camera.test/list.m3u8', new AbortController().signal);

    expect(result.body).toBe('#EXTM3U');
    expect(cancel).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'https://camera.test/list.m3u8',
      'https://camera.test/moved/list.m3u8',
      'https://camera.test/final/list.m3u8',
    ]);
  });

  it('too many redirects fails', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(redirect('/again')));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      defaultMediaDeps.fetchBytes('https://camera.test/a.ts', new AbortController().signal),
    ).rejects.toThrow(/ส่งต่อ/);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});

describe('non-ok vendor answer', () => {
  it('has short Thai user text and an English detail, and the log reason is the detail', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('nope', { status: 503 })));
    const error = (await defaultMediaDeps
      .fetchText('https://camera.test/list.m3u8', new AbortController().signal)
      .catch((e: unknown) => e)) as ExportFailure;

    expect(error).toBeInstanceOf(ExportFailure);
    expect(error.message).toMatch(/[฀-๿]/);
    expect(error.detail).toBe('HTTP 503');

    const wrapped = (await collectSegments('https://camera.test/list.m3u8', 4, defaultMediaDeps, new AbortController().signal).catch(
      (e: unknown) => e,
    )) as ExportFailure;
    expect(wrapped.detail).toBe('HTTP 503');
    expect(wrapped.detail).not.toMatch(/[฀-๿]/);
  });

  it('preserves an HTTP failure status for a segment without treating the body as video', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not available', { status: 404 })));
    await expect(defaultMediaDeps.fetchBytes('https://camera.test/segment.ts', new AbortController().signal)).rejects.toMatchObject({
      message: 'แพลตฟอร์มกล้องตอบ 404', detail: 'HTTP 404',
    });
  });
});

describe('evidence playlist polling delay', () => {
  it('waits for the requested duration before the next attempt', async () => {
    vi.useFakeTimers();
    const finished = vi.fn();
    const delay = defaultMediaDeps.sleep(2_000, new AbortController().signal).then(finished);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(finished).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await delay;
    expect(finished).toHaveBeenCalledOnce();
  });

  it.each([new Error('export canceled'), 'export canceled'])('cancels a pending delay immediately', async (reason) => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const delay = defaultMediaDeps.sleep(2_000, controller.signal);
    controller.abort(reason);

    if (reason instanceof Error) await expect(delay).rejects.toBe(reason);
    else await expect(delay).rejects.toMatchObject({ detail: 'aborted' });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('evidence media clock', () => {
  it('reads the wall clock', () => {
    vi.useFakeTimers({ now: new Date('2026-12-08T03:00:00Z') });

    expect(defaultMediaDeps.now()).toBe(Date.parse('2026-12-08T03:00:00Z'));
  });
});
