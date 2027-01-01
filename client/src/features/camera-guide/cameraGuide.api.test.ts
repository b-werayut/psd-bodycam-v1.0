import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { th } from '@/i18n/locales/th';
import { api, REQUEST_TIMEOUT_MS } from '@/lib/apiClient';
import { queryErrorDescription } from '@/lib/queryErrorCopy';
import { CAMERA_GUIDE_PATH, cameraGuideApi } from './cameraGuide.api';

const t = (key: keyof typeof th) => th[key];
const reasonShown = (opening: Promise<string>) => opening.then(() => 'opened', (error: unknown) => queryErrorDescription(error, t));

const answer = (status: number, redirected = false) =>
  Object.defineProperty(new Response(null, { status }), 'redirected', { value: redirected });

describe('cameraGuideApi.open', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let asked: string[];

  beforeEach(() => {
    asked = [];
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(api, 'post').mockImplementation(async (url) => {
      asked.push(`POST ${url}`);
      return { data: '' };
    });
    fetchMock.mockImplementation(async (url, init) => {
      asked.push(`${init?.method} ${String(url)}`);
      return answer(200);
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('asks for the cookie first, then whether the guide opens with it', async () => {
    await expect(cameraGuideApi.open()).resolves.toBe(CAMERA_GUIDE_PATH);
    expect(asked).toEqual(['POST /camera-guide/session', 'HEAD /nwl-mpt230/']);
  });

  it('does not try the guide without the cookie', async () => {
    vi.mocked(api.post).mockRejectedValue(new Error('no cookie'));
    await expect(cameraGuideApi.open()).rejects.toThrow('no cookie');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['refuses the cookie', answer(401)],
    ['is out of order', answer(500)],
    ['sends the browser back to this page', answer(200, true)],
  ])('fails when the guide %s', async (_what, response) => {
    fetchMock.mockResolvedValue(response);
    await expect(cameraGuideApi.open()).rejects.toThrow('camera guide did not open');
  });

  it('points to the connection when the guide cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(reasonShown(cameraGuideApi.open())).resolves.toBe(th['common.checkConnection']);
  });

  it('waits for the guide no longer than for any other request', async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
    fetchMock.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('too slow', 'TimeoutError')));
      limit.abort();
    }));

    await expect(reasonShown(cameraGuideApi.open())).resolves.toBe(th['common.checkConnection']);
    expect(timeout).toHaveBeenCalledWith(REQUEST_TIMEOUT_MS);
  });
});
