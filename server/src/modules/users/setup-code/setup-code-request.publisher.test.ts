import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../../../db/db.types';
import { SetupCodeRequestPublisher } from './setup-code-request.publisher';

const event = { userId: '1', username: 'op', displayName: 'Op' };

describe('SetupCodeRequestPublisher', () => {
  afterEach(() => vi.restoreAllMocks());

  it('does not query anything without a realtime gateway', async () => {
    const select = vi.fn();
    await new SetupCodeRequestPublisher({ select } as unknown as DrizzleDB, null).publish(event);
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
    await new SetupCodeRequestPublisher(db as unknown as DrizzleDB, gateway as never).publish(event);
    expect(warn).toHaveBeenCalledWith('Failed to push users:setup-code-requested: database unavailable');
    expect(gateway.bus.to).toHaveBeenCalledOnce();
    expect(gateway.bus.to).toHaveBeenCalledWith('users');
  });
});
