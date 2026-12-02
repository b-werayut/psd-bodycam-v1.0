import { describe, expect, it } from 'vitest';
import { readRefreshToken } from './refresh-token-source';

describe('readRefreshToken', () => {
  it('header wins over body and cookie', () => {
    expect(
      readRefreshToken({
        headers: { 'x-refresh-token': 'from-header', cookie: 'refresh_token=from-cookie' },
        body: { refreshToken: 'from-body' },
      }),
    ).toEqual({ raw: 'from-header', mode: 'body' });
  });

  it('body when no header', () => {
    expect(
      readRefreshToken({ headers: { cookie: 'refresh_token=from-cookie' }, body: { refreshToken: 'from-body' } }),
    ).toEqual({ raw: 'from-body', mode: 'body' });
  });

  it('cookie fallback returns mode cookie', () => {
    expect(readRefreshToken({ headers: { cookie: 'refresh_token=from-cookie' } })).toEqual({
      raw: 'from-cookie',
      mode: 'cookie',
    });
  });

  it('blank header and body are ignored', () => {
    expect(
      readRefreshToken({
        headers: { 'x-refresh-token': '  ', cookie: 'refresh_token=from-cookie' },
        body: { refreshToken: '' },
      }),
    ).toEqual({ raw: 'from-cookie', mode: 'cookie' });
  });

  it('a non-string body token is ignored', () => {
    expect(readRefreshToken({ headers: {}, body: { refreshToken: 42 } })).toBeNull();
  });

  it('none gives null', () => {
    expect(readRefreshToken({ headers: {} })).toBeNull();
  });
});
