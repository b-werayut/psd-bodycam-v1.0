import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BroadcastBus } from '../../common/realtime-bus/realtime-bus.types';
import { AlertPublisher, alertRooms } from './alert-publisher.service';
import { audienceOf } from './alert-types';

vi.mock('./alert-types', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./alert-types')>();
  return { ...actual, audienceOf: vi.fn(actual.audienceOf) };
});

describe('alertRooms', () => {
  it('sends admin alerts to each super admin user room', () => {
    expect(alertRooms('admin', [1n, '2'])).toEqual(['user:1', 'user:2']);
  });

  it('sends admin alerts nowhere without super admins', () => {
    expect(alertRooms('admin', [])).toEqual([]);
  });

  it('sends operator alerts to the alerts room', () => {
    expect(alertRooms('operator', [1n])).toEqual(['alerts']);
  });
});

describe('alert publishing failures', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([new Error('realtime is down'), 'realtime is down'])('logs broadcast failures without rejecting alert creation', async (failure) => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const emit = vi.fn().mockImplementation(() => { throw failure; });
    const bus: BroadcastBus = { to: () => ({ emit, to: (room) => bus.to(room) }) };
    const select = () => ({ from: () => ({ innerJoin: () => ({ where: async () => [{ id: 6n }] }) }) });
    const [db, gateway] = [{ select }, { bus }] as unknown as ConstructorParameters<typeof AlertPublisher>;
    const publisher = new AlertPublisher(db, gateway);
    const change = { alertId: '7', alertType: 13, status: 2 } as const;

    await expect(publisher.publish(change.alertType, 'alert:changed', change)).resolves.toBeUndefined();

    expect(emit).toHaveBeenCalledWith('alert:changed', change);
    expect(warn).toHaveBeenCalledWith('Failed to push alert:changed: realtime is down');
  });

  it('sends operator alerts to the alerts room without looking up super admins', async () => {
    vi.mocked(audienceOf).mockReturnValueOnce('operator');
    const rooms: string[] = [];
    const emit = vi.fn();
    const bus: BroadcastBus = { to: (room) => { rooms.push(room); return { emit, to: (next) => bus.to(next) }; } };
    const select = vi.fn();
    const [db, gateway] = [{ select }, { bus }] as unknown as ConstructorParameters<typeof AlertPublisher>;
    const change = { alertId: '8', alertType: 4, status: 3 } as const;

    await new AlertPublisher(db, gateway).publish(change.alertType, 'alert:changed', change);

    expect(rooms).toEqual(['alerts']);
    expect(emit).toHaveBeenCalledWith('alert:changed', change);
    expect(select).not.toHaveBeenCalled();
  });

  it('skips admin recipient lookup when there is no realtime bus', async () => {
    const select = vi.fn();
    const [db, gateway] = [{ select }, { bus: null }] as unknown as ConstructorParameters<typeof AlertPublisher>;
    await new AlertPublisher(db, gateway).publish(13, 'alert:changed', { alertId: '7', alertType: 13, status: 2 });
    expect(select).not.toHaveBeenCalled();
  });
});
