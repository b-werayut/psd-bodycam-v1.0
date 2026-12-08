import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RedisLockService } from '../../common/lock/redis-lock.service';
import type { BroadcastBus } from '../../common/realtime-bus/realtime-bus.types';
import type { DrizzleDB } from '../../db/db.types';
import type { TeamCameraStatusPublisher } from '../mobile/team-camera-status.publisher';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import { CameraStatusRefreshJob } from './camera-status-refresh.job';
import type { DeviceStatusDisplayService, DisplayStatus } from './device-status-display.service';

const ONLINE = { platformState: 'online', platformStatusFetchedAt: '2026-11-25T01:00:00.000Z' } satisfies DisplayStatus;
const FALLBACK = { ...ONLINE, platformStatusFetchedAt: null } satisfies DisplayStatus;

function setup(withBus = true, teamPublish: TeamCameraStatusPublisher['publish'] = async () => undefined) {
  const devices = [{ id: 1n, vendorDeviceId: 'camera-1' }];
  const select = vi.fn(() => ({ from: () => ({ where: async () => devices }) }));
  const statuses = vi.fn<DeviceStatusDisplayService['statuses']>().mockResolvedValue(new Map([['1', ONLINE]]));
  const broadcasts: [string, string][] = [];
  const bus: BroadcastBus = {
    to: (room) => ({
      emit: (event) => { broadcasts.push([room, event]); },
      to: (nextRoom) => bus.to(nextRoom),
    }),
  };
  const withLock: RedisLockService['withLock'] = async (_key, _ttl, work) => work();
  const teamChanges: string[][] = [];
  const job = new CameraStatusRefreshJob(
    { select } as unknown as DrizzleDB,
    { statuses } as unknown as DeviceStatusDisplayService,
    { withLock } as unknown as RedisLockService,
    { bus: withBus ? bus : null } as RealtimeGateway,
    {
      publish: (ids: readonly string[]) => {
        teamChanges.push([...ids]);
        return teamPublish(ids);
      },
    } as unknown as TeamCameraStatusPublisher,
  );
  return { job, devices, statuses, broadcasts, teamChanges };
}

const CHANGE_EVENTS = [
  ['work-orders', 'workorder:camera-status-changed'],
  ['tracking', 'tracking:camera-status-changed'],
];

describe('CameraStatusRefreshJob', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('skips the camera status request when the broadcast bus is absent', async () => {
    const { job, statuses } = setup(false);
    await job.runOnce();
    expect(statuses).not.toHaveBeenCalled();
  });

  it('notifies both rooms on the first observation and ignores a timestamp-only refresh', async () => {
    const { job, devices, statuses, broadcasts } = setup();
    await job.runOnce();
    statuses.mockResolvedValue(new Map([['1', { ...ONLINE, platformStatusFetchedAt: '2026-11-25T01:01:00.000Z' }]]));
    await job.runOnce();

    expect(statuses).toHaveBeenCalledWith(devices);
    expect(broadcasts).toEqual(CHANGE_EVENTS);
  });

  it.each([
    ['the state changes', new Map<string, DisplayStatus>([['1', { ...ONLINE, platformState: 'offline' }]])],
    ['a camera is replaced', new Map<string, DisplayStatus>([['2', ONLINE]])],
    ['DSS falls back to stored state', new Map<string, DisplayStatus>([['1', FALLBACK]])],
    ['a camera disappears', new Map<string, DisplayStatus>()],
  ])('notifies both rooms when %s', async (_case, updated) => {
    const { job, statuses, broadcasts } = setup();
    await job.runOnce();
    broadcasts.length = 0;
    statuses.mockResolvedValue(updated);
    await job.runOnce();
    await job.runOnce();

    expect(broadcasts).toEqual(CHANGE_EVENTS);
  });

  it.each([new Error('DSS unavailable'), 'DSS unavailable'])('logs a failed refresh and retries on schedule', async (failure) => {
    vi.useFakeTimers();
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { job, statuses, broadcasts } = setup();
    statuses.mockRejectedValueOnce(failure);
    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);

    expect(warn).toHaveBeenCalledWith('Could not refresh camera statuses: DSS unavailable');
    expect(broadcasts).toEqual([]);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(broadcasts).toEqual(CHANGE_EVENTS);

    job.onApplicationShutdown();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(statuses).toHaveBeenCalledTimes(2);
  });

  it('hands team leaders only the cameras whose state changed', async () => {
    const { job, statuses, teamChanges } = setup();
    statuses.mockResolvedValue(new Map<string, DisplayStatus>([['1', ONLINE], ['2', ONLINE]]));
    await job.runOnce();
    statuses.mockResolvedValue(new Map<string, DisplayStatus>([['1', ONLINE], ['2', { ...ONLINE, platformState: 'offline' }]]));
    await job.runOnce();
    statuses.mockResolvedValue(
      new Map<string, DisplayStatus>([['1', { ...ONLINE, platformStatusFetchedAt: '2026-11-25T01:02:00.000Z' }], ['2', FALLBACK]]),
    );
    await job.runOnce();

    expect(teamChanges).toEqual([['1', '2'], ['2'], ['2']]);
  });

  it.each([new Error('scope query failed'), 'scope query failed'])('a failed team leader notice is logged and does not stop the web events', async (failure) => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { job, broadcasts } = setup(true, () => Promise.reject(failure));
    await job.runOnce();

    expect(broadcasts).toEqual(CHANGE_EVENTS);
    expect(warn).toHaveBeenCalledWith('Could not notify team leaders of camera status changes: scope query failed');
  });

  it('discards an in-flight observation and does not reschedule after shutdown', async () => {
    vi.useFakeTimers();
    const { job, statuses, broadcasts } = setup();
    let resolveStatuses!: (value: Map<string, DisplayStatus>) => void;
    statuses.mockReturnValue(new Promise((resolve) => { resolveStatuses = resolve; }));
    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    job.onApplicationShutdown();
    resolveStatuses(new Map([['1', ONLINE]]));
    await vi.advanceTimersByTimeAsync(30_000);

    expect(broadcasts).toEqual([]);
    expect(statuses).toHaveBeenCalledTimes(1);
  });
});
