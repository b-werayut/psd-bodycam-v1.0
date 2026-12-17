import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import { emitUsersChanged } from './user-events';

afterEach(() => vi.restoreAllMocks());

describe('emitUsersChanged', () => {
  it('signals user readers to refetch without broadcasting account details', () => {
    const sent: { room: string; event: string; payload: unknown }[] = [];
    const realtime = {
      bus: {
        to: (room: string) => ({
          emit: (event: string, payload: unknown) => sent.push({ room, event, payload }),
        }),
      },
    } as unknown as RealtimeGateway;

    emitUsersChanged(realtime);

    expect(sent).toEqual([{ room: 'users', event: 'users:changed', payload: {} }]);
  });

  it.each([null, { bus: null }])('allows account changes when realtime is unavailable (%j)', (realtime) => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    expect(() => emitUsersChanged(realtime as RealtimeGateway | null)).not.toThrow();
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    [new Error('socket unavailable'), 'socket unavailable'],
    ['redis unavailable', 'redis unavailable'],
  ])('logs a failed broadcast without failing the committed mutation (%s)', (error, message) => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const realtime = {
      bus: { to: () => ({ emit: () => { throw error; } }) },
    } as unknown as RealtimeGateway;

    expect(() => emitUsersChanged(realtime)).not.toThrow();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(`Failed to push users:changed: ${message}`);
  });
});
