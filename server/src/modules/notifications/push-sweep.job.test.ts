import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../../db/db.types';
import type { AuthCodePushService } from './auth-code-push.service';
import type { NotificationPushService } from './notification-push.service';
import { PUSH_SWEEP_INTERVAL_MS, PushSweepJob } from './push-sweep.job';

const at = new Date('2026-11-29T00:00:00.000Z');

function setup() {
  const limit = vi.fn<() => Promise<{ id: bigint }[]>>().mockResolvedValue([{ id: 10n }, { id: 11n }]);
  const db = { select: () => ({ from: () => ({ where: () => ({ orderBy: () => ({ limit }) }) }) }) };
  const deliver = vi.fn<NotificationPushService['deliver']>().mockResolvedValue('sent');
  const codes = { deliver: vi.fn<AuthCodePushService['deliver']>().mockResolvedValue('sent') };
  const job = new PushSweepJob(
    db as unknown as DrizzleDB,
    { deliver } as unknown as NotificationPushService,
    codes as unknown as AuthCodePushService,
  );
  return { job, limit, deliver, codes };
}

describe('PushSweepJob scheduling', () => {
  beforeEach(() => vi.useFakeTimers({ now: at }));
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('logs a delivery failure and sends the next pending notification', async () => {
    const warning = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { job, deliver } = setup();
    deliver.mockRejectedValueOnce(new Error('provider unavailable'));

    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(PUSH_SWEEP_INTERVAL_MS - 1);
    expect(deliver).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(warning).toHaveBeenCalledWith('Push for notification 10 failed: provider unavailable');
    expect(deliver).toHaveBeenLastCalledWith(11n, new Date(at.getTime() + PUSH_SWEEP_INTERVAL_MS));
    await job.onApplicationShutdown();
  });

  it('logs an auth code delivery failure and sends the next pending code', async () => {
    const warning = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { job, codes } = setup();
    codes.deliver.mockRejectedValueOnce(new Error('provider unavailable'));

    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(PUSH_SWEEP_INTERVAL_MS);

    expect(warning).toHaveBeenCalledWith('Push for auth code request 10 failed: provider unavailable');
    expect(codes.deliver.mock.calls.map(([id]) => id)).toEqual([10n, 11n]);
    await job.onApplicationShutdown();
  });

  it('schedules another sweep after a database failure', async () => {
    const warning = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { job, limit, deliver } = setup();
    limit.mockRejectedValueOnce(new Error('database unavailable'));
    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(PUSH_SWEEP_INTERVAL_MS);
    expect(deliver).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledWith('Push sweep failed, retrying next round: database unavailable');

    await vi.advanceTimersByTimeAsync(PUSH_SWEEP_INTERVAL_MS);
    expect(deliver.mock.calls.map(([id]) => id)).toEqual([10n, 11n]);
    await job.onApplicationShutdown();
  });

  it('waits for active delivery on shutdown and does not start the next item or sweep', async () => {
    const { job, deliver } = setup();
    let finish!: (outcome: 'sent') => void;
    deliver.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(PUSH_SWEEP_INTERVAL_MS);

    const stopped = vi.fn();
    const shutdown = job.beforeApplicationShutdown().then(stopped);
    await vi.advanceTimersByTimeAsync(PUSH_SWEEP_INTERVAL_MS);
    expect(stopped).not.toHaveBeenCalled();
    finish('sent');
    await shutdown;
    await vi.advanceTimersByTimeAsync(PUSH_SWEEP_INTERVAL_MS);

    expect(deliver.mock.calls.map(([id]) => id)).toEqual([10n]);
    await job.onApplicationShutdown();
  });
});
