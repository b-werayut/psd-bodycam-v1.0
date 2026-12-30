import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Devices, TrackingSessions, WorkOrders } from '../../db/schema';
import { DashboardService, type DashboardOverview } from './dashboard.service';

const result = (tag: string): DashboardOverview => ({
  generatedAt: tag,
  cameras: { total: 0, online: 0, offline: 0, unknown: 0 },
  activeSessions: [],
  workOrders: { planned: 0, open: 0, closedToday: 0, cancelledToday: 0 },
  usage: { days: [], topCameras: [], totalSessions: 0 },
});

describe('DashboardService overview memo', () => {
  let service: DashboardService;
  let compute: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    service = new DashboardService({} as never, {} as never);
    compute = vi.fn();
    (service as unknown as { compute: unknown }).compute = compute;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('two concurrent calls share one computation', async () => {
    let release!: (v: DashboardOverview) => void;
    compute.mockReturnValue(new Promise<DashboardOverview>((resolve) => (release = resolve)));

    const a = service.overview();
    const b = service.overview();
    release(result('one'));

    expect(await a).toBe(await b);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it('calls within 2 s of each other share one result', async () => {
    compute.mockResolvedValue(result('one'));

    await service.overview();
    vi.advanceTimersByTime(1999);
    await service.overview();

    expect(compute).toHaveBeenCalledTimes(1);
  });

  it('a page that reloads 2 s after an event never gets numbers read before that event', async () => {
    let release!: (v: DashboardOverview) => void;
    compute
      .mockReturnValueOnce(new Promise<DashboardOverview>((resolve) => (release = resolve)))
      .mockResolvedValueOnce(result('after the event'));

    const before = service.overview();
    vi.advanceTimersByTime(1500);
    release(result('before the event'));
    await before;
    vi.advanceTimersByTime(500);

    expect((await service.overview()).generatedAt).toBe('after the event');
  });

  it('a call after the 2 s window recomputes', async () => {
    compute.mockResolvedValueOnce(result('one')).mockResolvedValueOnce(result('two'));

    await service.overview();
    vi.advanceTimersByTime(2000);
    const second = await service.overview();

    expect(second.generatedAt).toBe('two');
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('a slow failure does not throw away the result of a newer computation', async () => {
    let fail!: (cause: Error) => void;
    compute
      .mockReturnValueOnce(new Promise<DashboardOverview>((_resolve, reject) => (fail = reject)))
      .mockResolvedValueOnce(result('new'));

    const slow = service.overview();
    vi.advanceTimersByTime(2000);
    await service.overview();
    fail(new Error('boom'));
    await expect(slow).rejects.toThrow('boom');

    expect((await service.overview()).generatedAt).toBe('new');
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('a failed computation is not cached', async () => {
    compute.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(result('ok'));

    await expect(service.overview()).rejects.toThrow('boom');
    const next = await service.overview();

    expect(next.generatedAt).toBe('ok');
    expect(compute).toHaveBeenCalledTimes(2);
  });
});

const queryResult = (rows: unknown[]): unknown => {
  const chain: unknown = new Proxy(
    {},
    {
      get: (_target, key) =>
        key === 'then' ? (resolve: (value: unknown[]) => unknown) => resolve(rows) : () => chain,
    },
  );
  return chain;
};

describe('DashboardService overview data', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps a top camera whose device row cannot be found and counts cameras as unknown when the status lookup fails', async () => {
    const now = new Date('2026-12-08T05:00:00Z');
    const rowsByTable = new Map<unknown, unknown[][]>([
      [Devices, [[{ id: 5n, vendorDeviceId: 'V-5', code: 'CAM-5', name: 'กล้อง 5', status: 1 }], []]],
      [
        TrackingSessions,
        [[{
          id: 1n,
          deviceId: 77n,
          startedAt: new Date('2026-12-08T03:00:00Z'),
          endedAt: new Date('2026-12-08T04:00:00Z'),
        }]],
      ],
      [WorkOrders, [[{ planned: 0, open: 0, closedToday: 0, cancelledToday: 0 }]]],
    ]);
    const db = {
      execute: async () => [{ now }],
      select: () => ({ from: (table: unknown) => queryResult(rowsByTable.get(table)!.shift()!) }),
    };
    const display = { statuses: vi.fn().mockRejectedValue('status service unreachable') };
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    const overview = await new DashboardService(db as never, display as never).overview();

    expect(overview.cameras).toEqual({ total: 1, online: 0, offline: 0, unknown: 1 });
    expect(overview.usage.totalSessions).toBe(1);
    expect(overview.usage.topCameras).toEqual([
      { deviceId: '77', deviceCode: '77', deviceName: null, usageSeconds: 3600, sessions: 1 },
    ]);
    expect(warn).toHaveBeenCalledWith(
      'Could not get camera status for the dashboard, counting cameras as unknown: status service unreachable',
    );
  });
});
