import type { RedisClientType } from 'redis';
import { expect, it, vi } from 'vitest';
import type { DssClient } from '../../common/dss/dss-client';
import type { SettingsService } from '../../common/settings/settings.service';
import type { DrizzleDB } from '../../db/db.types';
import { DeviceStatusDisplayService } from './device-status-display.service';

it.each(['{}', 'not JSON'])('uses DSS for a malformed cache entry (%s) and keeps valid cache hits', async (badEntry) => {
  const at = '2026-12-01T01:00:00.000Z';
  const redis = {
    isReady: true,
    mGet: async () => [badEntry, JSON.stringify({ s: 'offline', at })],
    set: async () => 'OK',
  };
  const dss = {
    listDevices: vi.fn<DssClient['listDevices']>().mockResolvedValue({
      devices: [],
      complete: true,
      fetchedAt: new Date('2026-12-01T02:00:00.000Z'),
    }),
  };
  const settings = { getInt: async () => 60 };
  const service = new DeviceStatusDisplayService(
    redis as unknown as RedisClientType,
    dss as unknown as DssClient,
    settings as unknown as SettingsService,
    {} as DrizzleDB,
  );

  const statuses = await service.statuses([{ id: 1n, vendorDeviceId: 'one' }, { id: 2n, vendorDeviceId: 'two' }]);

  expect(statuses.get('1')).toEqual({ platformState: 'unknown', platformStatusFetchedAt: '2026-12-01T02:00:00.000Z' });
  expect(statuses.get('2')).toEqual({ platformState: 'offline', platformStatusFetchedAt: at });
});
