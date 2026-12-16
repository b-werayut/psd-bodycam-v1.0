import { describe, expect, it } from 'vitest';
import { rateLimitKey, rateLimitSpec, type RateLimitName } from './rate-limit-specs';

describe('rate limit specs (P0: auth only)', () => {
  it('defaults: login 60, sso 60, refresh 120, booking-inbound 600 per minute, keyed by IP', () => {
    const expected: Record<Exclude<RateLimitName, 'evidence-export' | 'evidence-download' | 'gps-export' | 'gps-download' | 'auth-self-service' | 'auth-pin' | 'auth-binding' | 'auth-setup' | 'auth-setup-request'>, number> = { 'auth-login': 60, 'auth-sso': 60, 'auth-refresh': 120, 'booking-inbound': 600 };
    expect(rateLimitSpec('evidence-export', {})).toEqual({ limit: 30, windowSeconds: 3600, keyBy: 'user' });
    expect(rateLimitSpec('evidence-download', {})).toEqual({ limit: 60, windowSeconds: 60 });
    expect(rateLimitSpec('gps-export', {})).toEqual({ limit: 10, windowSeconds: 3600, keyBy: 'user' });
    expect(rateLimitSpec('gps-download', {})).toEqual({ limit: 60, windowSeconds: 60 });
    for (const [name, limit] of Object.entries(expected) as [RateLimitName, number][]) {
      expect(rateLimitSpec(name, {})).toEqual({ limit, windowSeconds: 60 });
    }
  });

  it('self-service is 10 per hour and pin is 30 per minute, keyed by IP, both read from env', () => {
    expect(rateLimitSpec('auth-self-service', {})).toEqual({ limit: 10, windowSeconds: 3600 });
    expect(rateLimitSpec('auth-pin', {})).toEqual({ limit: 30, windowSeconds: 60 });
    expect(rateLimitSpec('auth-self-service', { AUTH_SELF_SERVICE_RATE_LIMIT_PER_HOUR: '4' }).limit).toBe(4);
    expect(rateLimitSpec('auth-pin', { AUTH_PIN_RATE_LIMIT_PER_MIN: '5' }).limit).toBe(5);
  });

  it('device binding has its own per-minute quota of 60, keyed by IP, read from env', () => {
    expect(rateLimitSpec('auth-binding', {})).toEqual({ limit: 60, windowSeconds: 60 });
    expect(rateLimitSpec('auth-setup', {})).toEqual({ limit: 10, windowSeconds: 3600 });
    expect(rateLimitSpec('auth-setup', { AUTH_SETUP_RATE_LIMIT_PER_HOUR: '3' }).limit).toBe(3);
    expect(rateLimitSpec('auth-setup-request', {})).toEqual({ limit: 5, windowSeconds: 3600 });
    expect(rateLimitSpec('auth-setup-request', { AUTH_SETUP_REQUEST_RATE_LIMIT_PER_HOUR: '2' }).limit).toBe(2);
    expect(rateLimitSpec('auth-binding', { AUTH_BINDING_RATE_LIMIT_PER_MIN: '12' }).limit).toBe(12);
  });

  it('reads the per-minute limit from env', () => {
    expect(rateLimitSpec('auth-login', { AUTH_LOGIN_RATE_LIMIT_PER_MIN: '2' }).limit).toBe(2);
    expect(rateLimitSpec('auth-sso', { AUTH_SSO_RATE_LIMIT_PER_MIN: '7' }).limit).toBe(7);
    expect(rateLimitSpec('auth-refresh', { AUTH_REFRESH_RATE_LIMIT_PER_MIN: '9' }).limit).toBe(9);
  });

  it('ignores zero, negative, fractional and garbage env values', () => {
    for (const raw of ['0', '-5', '1.5', 'abc', '']) {
      expect(rateLimitSpec('auth-login', { AUTH_LOGIN_RATE_LIMIT_PER_MIN: raw }).limit).toBe(60);
    }
  });

  it('keys by name + IP, with a stable placeholder when the IP is unknown', () => {
    expect(rateLimitKey('auth-login', '203.0.113.5')).toBe('auth-login:ip:203.0.113.5');
    expect(rateLimitKey('auth-refresh', undefined)).toBe('auth-refresh:ip:unknown');
    expect(rateLimitKey('evidence-export', '203.0.113.5', 7n)).toBe('evidence-export:user:7');
    expect(rateLimitSpec('evidence-download', {}).keyBy).toBeUndefined();
  });
});
