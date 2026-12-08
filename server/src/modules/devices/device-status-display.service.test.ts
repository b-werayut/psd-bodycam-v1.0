import { Logger } from '@nestjs/common';
import type { RedisClientType } from 'redis';
import { afterEach, expect, it, vi } from 'vitest';
import type { DssClient } from '../../common/dss/dss-client';
import type { SettingsService } from '../../common/settings/settings.service';
import type { DrizzleDB } from '../../db/db.types';
import { DeviceStatusDisplayService } from './device-status-display.service';

const DEVICES = [{ id: 1n, vendorDeviceId: 'one' }, { id: 2n, vendorDeviceId: 'two' }];
const DSS_FETCHED_AT = new Date('2026-12-01T02:00:00.000Z');

function serviceWith(redis: unknown, listDevices: DssClient['listDevices']) {
  const settings = { getInt: async () => 60 };
  const noStoredState = { select: () => ({ from: () => ({ where: async () => [] }) }) };
  return new DeviceStatusDisplayService(
    redis as RedisClientType | null,
    { listDevices } as unknown as DssClient,
    settings as unknown as SettingsService,
    noStoredState as unknown as DrizzleDB,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

it.each(['{}', 'not JSON', '[]', JSON.stringify({ s: 'online', at: 'not a date' })])(
  'uses DSS for a malformed cache entry (%s) and keeps valid cache hits',
  async (badEntry) => {
    const at = '2026-12-01T01:00:00.000Z';
    const redis = {
      isReady: true,
      mGet: async () => [badEntry, JSON.stringify({ s: 'offline', at })],
      set: async () => 'OK',
    };
    const listDevices = vi.fn<DssClient['listDevices']>().mockResolvedValue({ devices: [], complete: true, fetchedAt: DSS_FETCHED_AT });

    const statuses = await serviceWith(redis, listDevices).statuses(DEVICES);

    expect(statuses.get('1')).toEqual({ platformState: 'unknown', platformStatusFetchedAt: DSS_FETCHED_AT.toISOString() });
    expect(statuses.get('2')).toEqual({ platformState: 'offline', platformStatusFetchedAt: at });
  },
);

it.each([new Error('DSS down'), 'DSS down'])('falls back to the stored status and logs why when DSS fails', async (failure) => {
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

  const statuses = await serviceWith(null, () => Promise.reject(failure)).statuses(DEVICES);

  expect([...statuses.values()]).toEqual([
    { platformState: 'unknown', platformStatusFetchedAt: null },
    { platformState: 'unknown', platformStatusFetchedAt: null },
  ]);
  expect(warn).toHaveBeenCalledWith('Could not get camera status from DSS, using the latest status in the system instead: DSS down');
});

it.each([new Error('READONLY'), 'READONLY'])('asks DSS and logs both cache failures when Redis rejects reads and writes', async (failure) => {
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  const redis = { isReady: true, mGet: () => Promise.reject(failure), set: () => Promise.reject(failure) };
  const listDevices = vi.fn<DssClient['listDevices']>().mockResolvedValue({
    devices: [{ vendorDeviceId: 'one', deviceName: null, vendorType: null, model: null, serialNo: null, online: true }],
    complete: true,
    fetchedAt: DSS_FETCHED_AT,
  });

  const statuses = await serviceWith(redis, listDevices).statuses(DEVICES);

  expect(statuses.get('1')).toEqual({ platformState: 'online', platformStatusFetchedAt: DSS_FETCHED_AT.toISOString() });
  expect(warn.mock.calls.map(([message]) => message)).toEqual([
    'Could not read the camera status cache, asking DSS directly: READONLY',
    'Could not write the camera status cache: READONLY',
  ]);
});
