import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../../db/db.types';
import { SETTING_DEFAULTS } from './setting-spec';
import { SettingsService } from './settings.service';

function setup() {
  const query = vi.fn<() => Promise<{ value: string }[]>>();
  const db = { select: () => ({ from: () => ({ where: () => ({ limit: query }) }) }) };
  return { settings: new SettingsService(db as unknown as DrizzleDB), query };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('SettingsService', () => {
  it('returns documented defaults for unset settings of each type', async () => {
    const { settings, query } = setup();
    query.mockResolvedValue([]);
    await expect(settings.getInt('gps.poll-interval-seconds')).resolves.toBe(SETTING_DEFAULTS['gps.poll-interval-seconds']);
    await expect(settings.getBool('streaming.enabled')).resolves.toBe(SETTING_DEFAULTS['streaming.enabled']);
    await expect(settings.getString('gps.poll-interval-seconds')).resolves.toBe(String(SETTING_DEFAULTS['gps.poll-interval-seconds']));
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('falls back and logs the key when a stored integer is invalid', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { settings, query } = setup();
    query.mockResolvedValue([{ value: 'unknown' }]);

    await expect(settings.getInt('gps.poll-interval-seconds')).resolves.toBe(SETTING_DEFAULTS['gps.poll-interval-seconds']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("'gps.poll-interval-seconds' = 'unknown' is not an integer"));
  });

  it.each([new Error('DB unavailable'), 'DB unavailable'])('returns the default without caching a failed database read', async (failure) => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { settings, query } = setup();
    query.mockRejectedValueOnce(failure).mockResolvedValueOnce([{ value: '45' }]);

    await expect(settings.getInt('gps.poll-interval-seconds')).resolves.toBe(SETTING_DEFAULTS['gps.poll-interval-seconds']);
    await expect(settings.getInt('gps.poll-interval-seconds')).resolves.toBe(45);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('DB unavailable'));
  });

  it('logs the database error behind a failed settings query', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { settings, query } = setup();
    query.mockRejectedValueOnce(
      Object.assign(new Error('Failed query: select "SettingValue"'), {
        cause: Object.assign(new Error('relation "Settings" does not exist'), { code: '42P01' }),
      }),
    );

    await expect(settings.getInt('gps.poll-interval-seconds')).resolves.toBe(SETTING_DEFAULTS['gps.poll-interval-seconds']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('caused by: [42P01] relation "Settings" does not exist'));
  });

  it('refreshes expired entries and clears cached values on global invalidation', async () => {
    vi.useFakeTimers();
    const { settings, query } = setup();
    query.mockResolvedValueOnce([{ value: '10' }]).mockResolvedValueOnce([{ value: '20' }]).mockResolvedValueOnce([{ value: '30' }]);

    await expect(settings.getInt('gps.poll-interval-seconds')).resolves.toBe(10);
    await vi.advanceTimersByTimeAsync(29_999);
    await expect(settings.getInt('gps.poll-interval-seconds')).resolves.toBe(10);
    await vi.advanceTimersByTimeAsync(1);
    await expect(settings.getInt('gps.poll-interval-seconds')).resolves.toBe(20);
    settings.invalidate();
    await expect(settings.getInt('gps.poll-interval-seconds')).resolves.toBe(30);
  });
});
