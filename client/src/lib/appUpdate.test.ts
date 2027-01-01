import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { shouldReloadForUpdate } from './appUpdate';

const RUNNING = '/assets/index-running.js';
const NEWER = '/assets/index-newer.js';

const request = vi.fn<typeof fetch>();

function page(entry: string, status = 200) {
  return new Response(`<!doctype html><script type="module" crossorigin src="${entry}"></script>`, { status });
}

function run(entry: string) {
  const script = document.createElement('script');
  script.type = 'module';
  script.setAttribute('src', entry);
  document.head.append(script);
}

describe('shouldReloadForUpdate', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', request);
    vi.spyOn(performance, 'now').mockReturnValue(30_000);
  });
  afterEach(() => {
    document.head.querySelectorAll('script').forEach((script) => script.remove());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    request.mockReset();
  });

  it('says yes when the server has replaced the running version', async () => {
    run(RUNNING);
    request.mockResolvedValue(page(NEWER));
    await expect(shouldReloadForUpdate()).resolves.toBe(true);
    expect(request).toHaveBeenCalledWith('/', expect.objectContaining({ cache: 'no-store' }));
  });

  it('says no when the server still has the running version', async () => {
    run(RUNNING);
    request.mockResolvedValue(page(RUNNING));
    await expect(shouldReloadForUpdate()).resolves.toBe(false);
  });

  it('says no when the server cannot be reached', async () => {
    run(RUNNING);
    request.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(shouldReloadForUpdate()).resolves.toBe(false);
  });

  it('says no when the server answers with an error page', async () => {
    run(RUNNING);
    request.mockResolvedValue(page(NEWER, 502));
    await expect(shouldReloadForUpdate()).resolves.toBe(false);
  });

  it('gives up on a server that does not finish its answer', async () => {
    run(RUNNING);
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
    request.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Too slow', 'TimeoutError')));
    }));
    const answer = shouldReloadForUpdate();
    limit.abort();
    await expect(answer).resolves.toBe(false);
    expect(timeout).toHaveBeenCalledWith(5_000);
  });

  it('says no for a page that was loaded moments ago, so a page cannot reload for ever', async () => {
    run(RUNNING);
    vi.spyOn(performance, 'now').mockReturnValue(29_999);
    request.mockResolvedValue(page(NEWER));
    await expect(shouldReloadForUpdate()).resolves.toBe(false);
    expect(request).not.toHaveBeenCalled();
  });

  it('says no when it cannot tell which version is running', async () => {
    request.mockResolvedValue(page(NEWER));
    await expect(shouldReloadForUpdate()).resolves.toBe(false);
    expect(request).not.toHaveBeenCalled();
  });
});
