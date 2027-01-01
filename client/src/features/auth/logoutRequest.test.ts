import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { api } from '@/lib/apiClient';
import { authApi } from './auth.api';

const relativeBase = api.defaults.baseURL;

beforeEach(() => {
  api.defaults.baseURL = 'http://localhost/api';
});

afterEach(() => {
  api.defaults.baseURL = relativeBase;
  vi.unstubAllGlobals();
});

it('keeps signing out after the page is gone, so no cookie outlives the session', async () => {
  const sent: Request[] = [];
  vi.stubGlobal('fetch', (request: Request) => {
    sent.push(request);
    return Promise.resolve(new Response(null, { status: 204 }));
  });

  await authApi.logout('abc');

  expect(sent).toHaveLength(1);
  const [request] = sent;
  expect(request.method).toBe('POST');
  expect(request.url).toBe('http://localhost/api/auth/logout');
  expect(request.keepalive).toBe(true);
  expect(request.credentials).toBe('include');
  expect(request.headers.get('authorization')).toBe('Bearer abc');
});
