import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../app.module';
import { TrackingWorkerModule } from '../tracking/tracking-worker.module';
import { SessionSweepService, sessionSweepOptions, type SweepResult } from './session-sweep.service';
import { SessionsModule } from './sessions.module';

const idleResult: SweepResult = { devices: 0, opened: 0, closed: 0, split: 0, discarded: 0, failed: 0, elapsedMs: 0 };

describe('sessionSweepOptions', () => {
  it('on by default', () => {
    expect(sessionSweepOptions({})).toEqual({ enabled: true });
  });

  it('SESSION_SWEEP_ENABLED=false / 0 / no turns it off, anything else keeps it on', () => {
    for (const value of ['false', '0', 'no', ' FALSE ', 'No']) {
      expect(sessionSweepOptions({ SESSION_SWEEP_ENABLED: value }).enabled).toBe(false);
    }
    for (const value of ['true', '1', 'yes', 'off', '']) {
      expect(sessionSweepOptions({ SESSION_SWEEP_ENABLED: value }).enabled).toBe(true);
    }
  });
});

describe('SessionsModule wiring', () => {
  it('provides SessionSweepService and is imported by the tracking worker only, never by the api AppModule', () => {
    expect(Reflect.getMetadata('providers', SessionsModule)).toEqual([SessionSweepService]);
    expect(Reflect.getMetadata('imports', TrackingWorkerModule)).toContain(SessionsModule);
    expect(Reflect.getMetadata('imports', AppModule)).not.toContain(SessionsModule);
  });
});

describe('SessionSweepService loop', () => {
  let logged: { error: ReturnType<typeof vi.spyOn>; log: ReturnType<typeof vi.spyOn> };

  beforeEach(() => {
    vi.useFakeTimers();
    logged = {
      error: vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
      log: vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
    };
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const build = () =>
    new SessionSweepService(undefined as never, undefined as never, undefined as never, undefined as never);

  it('a round slower than the interval never overlaps: the next starts 30 s after the previous ends', async () => {
    const service = build();
    let running = 0;
    let overlapped = false;
    const starts: number[] = [];
    const tick = vi.spyOn(service, 'tick').mockImplementation(async () => {
      if (running > 0) overlapped = true;
      running++;
      starts.push(Date.now());
      await new Promise((resolve) => setTimeout(resolve, 45_000));
      running--;
      return idleResult;
    });

    service.start();
    await vi.advanceTimersByTimeAsync(45_000 + 30_000 + 45_000 + 30_000 + 1);
    service.stop();

    expect(tick).toHaveBeenCalledTimes(3);
    expect(overlapped).toBe(false);
    expect(starts[1] - starts[0]).toBe(75_000);
    expect(starts[2] - starts[1]).toBe(75_000);
  });

  it('a failing round is logged and the loop goes on', async () => {
    const service = build();
    const tick = vi.spyOn(service, 'tick').mockRejectedValueOnce(new Error('boom')).mockResolvedValue(null);
    service.start();
    await vi.advanceTimersByTimeAsync(30_001);
    service.stop();
    expect(tick).toHaveBeenCalledTimes(2);
    expect(logged.error).toHaveBeenCalledWith('SessionSweep round failed: boom');
  });

  it('a round failing with something other than an Error is logged by its text', async () => {
    const service = build();
    vi.spyOn(service, 'tick').mockRejectedValueOnce('lock service unavailable').mockResolvedValue(null);
    service.start();
    await vi.advanceTimersByTimeAsync(1);
    service.stop();
    expect(logged.error).toHaveBeenCalledWith('SessionSweep round failed: lock service unavailable');
  });

  it('stop() while a round is running lets it finish and schedules no next round', async () => {
    const service = build();
    let finish!: () => void;
    const tick = vi.spyOn(service, 'tick').mockImplementation(
      () => new Promise((resolve) => (finish = () => resolve(idleResult))),
    );
    service.start();
    await vi.advanceTimersByTimeAsync(1);
    service.stop();
    finish();
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it('a restart while the previous round is still running leaves no round behind after the final stop()', async () => {
    const service = build();
    const finishers: (() => void)[] = [];
    const tick = vi.spyOn(service, 'tick').mockImplementation(
      () => new Promise((resolve) => finishers.push(() => resolve(idleResult))),
    );
    service.start();
    service.stop();
    service.start();
    for (const finish of finishers) finish();
    await vi.advanceTimersByTimeAsync(0);
    service.stop();

    await vi.advanceTimersByTimeAsync(120_000);
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it('stop() cancels the next round', async () => {
    const service = build();
    const tick = vi.spyOn(service, 'tick').mockResolvedValue(null);
    service.start();
    await vi.advanceTimersByTimeAsync(1);
    service.stop();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it('does not start on bootstrap when SESSION_SWEEP_ENABLED=false', async () => {
    vi.stubEnv('SESSION_SWEEP_ENABLED', 'false');
    const service = build();
    const tick = vi.spyOn(service, 'tick').mockResolvedValue(null);
    service.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(tick).not.toHaveBeenCalled();
    expect(logged.log).toHaveBeenCalledWith('SessionSweep is disabled (SESSION_SWEEP_ENABLED=false)');
    service.onApplicationShutdown();
  });

  it('starts on bootstrap when enabled and stops on shutdown', async () => {
    vi.stubEnv('SESSION_SWEEP_ENABLED', 'true');
    const service = build();
    const tick = vi.spyOn(service, 'tick').mockResolvedValue(null);
    service.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(30_001);
    service.onApplicationShutdown();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(tick).toHaveBeenCalledTimes(2);
  });
});


describe('SessionSweepService round', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('continues with the next camera if a transaction fails and reports a slow round', async () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const transaction = vi.fn()
      .mockRejectedValueOnce(new Error('transaction unavailable'))
      .mockImplementationOnce(async () => {
        vi.advanceTimersByTime(31_000);
        return { opened: 1, closed: 0, split: 0, discarded: 0 };
      });
    const db = {
      select: () => ({ from: () => ({ orderBy: async () => [{ id: 11n }, { id: 12n }] }) }),
      transaction,
    };
    const dependencies = [db, undefined, { getInt: async () => 4 }, { bus: null }] as unknown as
      ConstructorParameters<typeof SessionSweepService>;
    const service = new SessionSweepService(...dependencies);

    await expect(service.sweepOnce()).resolves.toEqual({
      devices: 1, opened: 1, closed: 0, split: 0, discarded: 0, failed: 1, elapsedMs: 31_000,
    });
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledWith('SessionSweep failed for device 11: transaction unavailable');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('SessionSweep round took 31 s for 1 cameras'));
  });

  it('pushes to the tracking room only for cameras whose transaction committed, and only when a realtime bus exists', async () => {
    vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    const room = { emit: vi.fn() };
    const bus = { to: vi.fn(() => room) };
    const transaction = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ opened: 0, closed: 0, split: 0, discarded: 0 });
    const db = {
      select: () => ({ from: () => ({ orderBy: async () => [{ id: 21n }, { id: 22n }] }) }),
      transaction,
    };
    const dependencies = [db, undefined, { getInt: async () => 4 }, { bus }] as unknown as
      ConstructorParameters<typeof SessionSweepService>;
    const service = new SessionSweepService(...dependencies);

    await expect(service.sweepOnce()).resolves.toMatchObject({ devices: 1, opened: 0, failed: 0 });
    expect(bus.to).toHaveBeenCalledTimes(1);
    expect(bus.to).toHaveBeenCalledWith('tracking');
    expect(room.emit).not.toHaveBeenCalled();
  });
});
