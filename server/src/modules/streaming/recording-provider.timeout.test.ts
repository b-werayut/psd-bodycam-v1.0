import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveStreamProvider } from './live-stream.provider';
import { RecordingProvider, type RecordingFile } from './recording-provider';

const records = { code: 1000, data: { records: [{ startTime: '1795658400', endTime: '1795662000' }] } };
const from = new Date('2026-11-26T01:00:00Z');
const to = new Date('2026-11-26T05:00:00Z');

function respondAfter(ms: number, payload: unknown, status = 200): typeof fetch {
  return (_url, init) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(new Response(JSON.stringify(payload), { status })), ms);
    init?.signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    }, { once: true });
  });
}

describe('recording search startup timeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('DSS_DRIVER', 'dss');
    vi.stubEnv('DSS_BASE_URL', 'http://dss.test');
    vi.stubEnv('DSS_API_KEY', 'test-key-test-key-test-key-test-key');
    vi.stubEnv('DSS_TIMEOUT_MS', '10000');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('loads files on the first search when DSS needs 19 seconds to start', async () => {
    const fetch = vi.fn(respondAfter(19_000, records));
    vi.stubGlobal('fetch', fetch);
    let result: RecordingFile[] | Error | undefined;
    void new RecordingProvider(new LiveStreamProvider()).search('V1', from, to)
      .then((files) => { result = files; }, (error: Error) => { result = error; });

    await vi.advanceTimersByTimeAsync(20_500);
    expect(result).toEqual([{
      startAt: new Date('2026-11-26T02:00:00Z'),
      endAt: new Date('2026-11-26T03:00:00Z'),
      durationSeconds: 3600,
    }]);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives a retry the remaining time after a temporary DSS failure', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockImplementationOnce(respondAfter(5_000, { code: 5000, data: null }))
      .mockImplementationOnce(respondAfter(19_000, records));
    vi.stubGlobal('fetch', fetch);
    let result: RecordingFile[] | Error | undefined;
    void new RecordingProvider(new LiveStreamProvider()).search('V1', from, to)
      .then((files) => { result = files; }, (error: Error) => { result = error; });

    await vi.advanceTimersByTimeAsync(24_500);
    expect(result).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('aborts a hung search within the browser timeout even with a longer generic DSS timeout', async () => {
    vi.stubEnv('DSS_TIMEOUT_MS', '60000');
    const fetch = vi.fn(respondAfter(60_000, records));
    vi.stubGlobal('fetch', fetch);
    let failure: Error | undefined;
    void new RecordingProvider(new LiveStreamProvider()).search('V1', from, to)
      .catch((error: Error) => { failure = error; });

    await vi.advanceTimersByTimeAsync(30_000);
    expect(failure).toBeInstanceOf(Error);
    expect(failure?.message).toContain('did not respond within');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not restart the full timeout when the retry hangs', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockImplementationOnce(respondAfter(5_000, { code: 5000, data: null }))
      .mockImplementationOnce(respondAfter(60_000, records));
    vi.stubGlobal('fetch', fetch);
    let failure: Error | undefined;
    void new RecordingProvider(new LiveStreamProvider()).search('V1', from, to)
      .catch((error: Error) => { failure = error; });

    await vi.advanceTimersByTimeAsync(30_000);
    expect(failure?.message).toContain('did not respond within 24500 ms');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not retry if the deadline passes while waiting between attempts', async () => {
    const fetch = vi.fn(respondAfter(1_000, { code: 5000, data: null }));
    vi.stubGlobal('fetch', fetch);
    let failure: Error | undefined;
    void new RecordingProvider(new LiveStreamProvider()).search('V1', from, to)
      .catch((error: Error) => { failure = error; });
    await vi.advanceTimersByTimeAsync(1_000);
    vi.setSystemTime(Date.now() + 30_000);
    await vi.advanceTimersByTimeAsync(500);
    expect(failure?.message).toContain('DSS recording search failed');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
