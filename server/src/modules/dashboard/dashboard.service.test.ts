import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardService, type DashboardOverview } from './dashboard.service';

const result = (tag: string): DashboardOverview => ({
  generatedAt: tag,
  cameras: { total: 0, online: 0, offline: 0, unknown: 0 },
  activeSessions: [],
  workOrders: { planned: 0, open: 0, closedToday: 0, cancelledToday: 0 },
  usage: { days: [], topCameras: [] },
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

  it('a call inside the 5 s window reuses the last result', async () => {
    compute.mockResolvedValue(result('one'));

    await service.overview();
    vi.advanceTimersByTime(4999);
    await service.overview();

    expect(compute).toHaveBeenCalledTimes(1);
  });

  it('a call after the 5 s window recomputes', async () => {
    compute.mockResolvedValueOnce(result('one')).mockResolvedValueOnce(result('two'));

    await service.overview();
    vi.advanceTimersByTime(5001);
    const second = await service.overview();

    expect(second.generatedAt).toBe('two');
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
