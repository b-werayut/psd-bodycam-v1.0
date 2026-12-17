import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../../../db/db.types';
import { ActivationRequestPublisher } from './activation-request.publisher';

describe('ActivationRequestPublisher', () => {
  afterEach(() => vi.restoreAllMocks());

  it('does not query anything without a realtime gateway', async () => {
    const select = vi.fn();
    await new ActivationRequestPublisher({ select } as unknown as DrizzleDB, null).publish(1n, 'request');
    expect(select).not.toHaveBeenCalled();
  });

  it('logs a failed lookup instead of failing the request', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const db = {
      select: () => {
        throw new Error('database unavailable');
      },
    };
    const gateway = { bus: { to: vi.fn(() => ({ emit: vi.fn() })) } };
    await new ActivationRequestPublisher(db as unknown as DrizzleDB, gateway as never).publish(1n, 'request');
    expect(warn).toHaveBeenCalledWith('Failed to push users:activation-requested: database unavailable');
    expect(gateway.bus.to).toHaveBeenCalledOnce();
    expect(gateway.bus.to).toHaveBeenCalledWith('users');
  });
});
