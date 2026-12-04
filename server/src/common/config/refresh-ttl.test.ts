import { describe, expect, it } from 'vitest';
import { refreshTtlMs, resolveRefreshTtl, webRefreshTtlHours } from './refresh-ttl';

describe('resolveRefreshTtl', () => {
  it('device TTL defaults to 720 hours and web to 8', () => {
    const plan = resolveRefreshTtl({});
    expect(plan.deviceHours).toBe(720);
    expect(plan.webHours).toBe(8);
    expect(plan.warnings).toEqual([]);
  });

  it('device TTL follows env', () => {
    expect(resolveRefreshTtl({ REFRESH_TOKEN_TTL_HOURS_DEVICE: '48' }).deviceHours).toBe(48);
  });

  it('device TTL does not follow the web value when unset', () => {
    expect(resolveRefreshTtl({ REFRESH_TOKEN_TTL_HOURS: '12' }).deviceHours).toBe(720);
  });

  it('invalid device TTL falls back to 720 with a warning', () => {
    const plan = resolveRefreshTtl({ REFRESH_TOKEN_TTL_HOURS_DEVICE: 'abc' });
    expect(plan.deviceHours).toBe(720);
    expect(plan.warnings.join(' ')).toContain('REFRESH_TOKEN_TTL_HOURS_DEVICE');
    expect(plan.warnings.join(' ')).toContain('720');
  });

  it('refreshTtlMs uses 720 hours for a registered device', () => {
    expect(refreshTtlMs({}, true)).toBe(720 * 3600 * 1000);
    expect(refreshTtlMs({}, false)).toBe(8 * 3600 * 1000);
  });

  it.each(['0', '-2', 'Infinity'])('falls back for an invalid web TTL of %s', (raw) => {
    const env = { REFRESH_TOKEN_TTL_HOURS: raw };
    expect(webRefreshTtlHours(env)).toBe(8);
    expect(resolveRefreshTtl(env).warnings).toEqual([
      expect.stringContaining(`REFRESH_TOKEN_TTL_HOURS='${raw}' is invalid`),
    ]);
  });

  it('keeps a shorter configured device TTL and warns that the values may be swapped', () => {
    const env = { REFRESH_TOKEN_TTL_HOURS: ' 12 ', REFRESH_TOKEN_TTL_HOURS_DEVICE: '6' };
    expect(resolveRefreshTtl(env)).toEqual({
      webHours: 12,
      deviceHours: 6,
      warnings: [expect.stringContaining('is shorter than REFRESH_TOKEN_TTL_HOURS (12 h)')],
    });
  });
});
