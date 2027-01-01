import { describe, expect, it } from 'vitest';
import { readCookie, webCookieOptions } from './web-cookie';

describe('webCookieOptions', () => {
  it('dev defaults: httpOnly, lax, not secure, as long as a web session, on the given path', () => {
    expect(webCookieOptions({}, '/somewhere/')).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/somewhere/',
      maxAge: 8 * 3600 * 1000,
    });
  });
});

describe('readCookie', () => {
  it('reads only the cookie with exactly that name', () => {
    const header = 'old_guide=1; guide=two; refresh_token=three';
    expect(readCookie(header, 'guide')).toBe('two');
    expect(readCookie(header, 'refresh_token')).toBe('three');
    expect(readCookie(header, 'uide')).toBeUndefined();
  });
});
