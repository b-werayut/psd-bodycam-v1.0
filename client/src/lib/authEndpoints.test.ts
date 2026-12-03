import { describe, expect, it } from 'vitest';

import { isAuthEndpoint } from './authEndpoints';

describe('isAuthEndpoint', () => {
  it('matches the endpoints that must never trigger a refresh', () => {
    for (const url of ['/auth/login', '/api/auth/refresh', '/auth/azure', '/auth/config', '/auth/logout']) {
      expect(isAuthEndpoint(url)).toBe(true);
    }
  });

  it('does not match other endpoints', () => {
    expect(isAuthEndpoint('/auth/me')).toBe(false);
    expect(isAuthEndpoint('/devices')).toBe(false);
  });

  it('is false without a url', () => {
    expect(isAuthEndpoint(undefined)).toBe(false);
    expect(isAuthEndpoint('')).toBe(false);
  });
});
