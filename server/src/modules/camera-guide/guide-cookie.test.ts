import { describe, expect, it } from 'vitest';
import { GUIDE_COOKIE, guideCookieOptions, readGuideCookie } from './guide-cookie';

describe('camera guide cookie', () => {
  it('goes only to the guide files and lasts as long as a web session', () => {
    expect(guideCookieOptions({})).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/nwl-mpt230/',
      maxAge: 8 * 3600 * 1000,
    });
    expect(guideCookieOptions({ REFRESH_TOKEN_TTL_HOURS: '2' }).maxAge).toBe(2 * 3600 * 1000);
  });

  it('follows COOKIE_SECURE and COOKIE_SAMESITE like the refresh cookie', () => {
    expect(guideCookieOptions({ COOKIE_SECURE: 'true' })).toMatchObject({ secure: true, sameSite: 'lax' });
    expect(guideCookieOptions({ COOKIE_SAMESITE: 'none' })).toMatchObject({ secure: true, sameSite: 'none' });
  });

  it('is read by its own name', () => {
    expect(GUIDE_COOKIE).toBe('camera_guide');
    expect(readGuideCookie('refresh_token=a; camera_guide=sealed-pass')).toBe('sealed-pass');
    expect(readGuideCookie(undefined)).toBeUndefined();
  });
});
