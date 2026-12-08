import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DssClient } from '../../common/dss/dss-client';
import type { RedisLockService } from '../../common/lock/redis-lock.service';
import { SETTING_DEFAULTS } from '../../common/settings/setting-spec';
import type { SettingsService } from '../../common/settings/settings.service';
import type { DrizzleDB } from '../../db/db.types';
import type { DeviceStatusService } from '../device-status/device-status.service';
import type { GpsIngestService } from './gps-ingest.service';
import { GpsPollService } from './gps-poll.service';

function setup() {
  const devices = [{ id: 1n, vendorDeviceId: 'cam-01' }, { id: 2n, vendorDeviceId: 'cam-02' }];
  const db = { select: () => ({ from: () => ({ where: () => ({ orderBy: async () => devices }) }) }) };
  const fetchReading = vi.fn<DssClient['fetchReading']>().mockImplementation(async (vendorDeviceId) => ({ vendorDeviceId, online: true, location: null }));
  const observations = vi.fn().mockResolvedValue({ changed: [] });
  const ingest = vi.fn().mockResolvedValue({ freshDeviceIds: [], stored: 0 });
  const runLocked: RedisLockService['withLock'] = async (_key, _ttl, run) => run();
  const withLock = vi.fn<RedisLockService['withLock']>().mockImplementation(runLocked);
  const getInt = vi.fn().mockResolvedValue(5);
  const poll = new GpsPollService(
    db as unknown as DrizzleDB, { fetchReading, listDevices: vi.fn() }, { applyObservations: observations } as unknown as DeviceStatusService,
    { ingest } as unknown as GpsIngestService, { withLock } as unknown as RedisLockService, { getInt } as unknown as SettingsService,
  );
  return { poll, fetchReading, observations, withLock, getInt };
}

describe('GpsPollService scheduling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('GPS_POLL_ENABLED', undefined);
    vi.stubEnv('GPS_POLL_CONCURRENCY', '2');
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('leaves the polling loop disabled when configured off', async () => {
    vi.stubEnv('GPS_POLL_ENABLED', 'false');
    const { poll, withLock } = setup();
    poll.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(withLock).not.toHaveBeenCalled();
  });

  it.each([new Error('database unavailable'), 'database unavailable'])('retries a failed round at the default interval when settings are unavailable', async (failure) => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { poll, withLock, getInt, fetchReading } = setup();
    withLock.mockRejectedValueOnce(failure);
    getInt.mockRejectedValueOnce(new Error('settings unavailable'));
    poll.onApplicationBootstrap();

    const fallbackDelay = SETTING_DEFAULTS['gps.poll-interval-seconds'] * 1000;
    await vi.advanceTimersByTimeAsync(fallbackDelay - 1);
    expect(error).toHaveBeenCalledWith('GpsPoll round failed: database unavailable');
    expect(fetchReading).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchReading.mock.calls.map(([id]) => id)).toEqual(['cam-01', 'cam-02']);
    poll.onApplicationShutdown();
    await vi.advanceTimersByTimeAsync(fallbackDelay);
    expect(withLock).toHaveBeenCalledTimes(2);
  });

  it.each([new Error('camera timeout'), 'camera timeout'])('counts a camera that fails and logs the first reason', async (failure) => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { poll, fetchReading, observations } = setup();
    fetchReading.mockRejectedValueOnce(failure);

    const result = await poll.tick();

    expect(result).toMatchObject({ devices: 2, observed: 1, failed: 1 });
    expect(observations).toHaveBeenCalledWith([{ deviceId: 2n, state: 1 }]);
    expect(error).toHaveBeenCalledWith('Failed to fetch GPS/status for 1/2 cameras: camera timeout');
  });

  it('finishes a slow round without overlapping and stops after shutdown', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { poll, fetchReading, observations, withLock } = setup();
    fetchReading.mockImplementationOnce(async (vendorDeviceId) => {
      await new Promise((resolve) => setTimeout(resolve, 6_000));
      return { vendorDeviceId, online: true, location: null };
    });

    poll.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(withLock).toHaveBeenCalledOnce();
    expect(observations).not.toHaveBeenCalled();
    poll.onApplicationShutdown();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(observations.mock.calls[0][0]).toEqual(expect.arrayContaining([{ deviceId: 1n, state: 1 }, { deviceId: 2n, state: 1 }]));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('GpsPoll round took 6 s'));
    expect(withLock).toHaveBeenCalledOnce();
  });
});
