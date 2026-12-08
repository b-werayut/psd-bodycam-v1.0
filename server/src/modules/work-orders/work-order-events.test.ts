import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import { emitWorkOrderChanged, WORKORDER_CHANGED } from './work-order-events';
import type { WorkOrderChange } from './work-order-writer.service';

const change = (over: Partial<WorkOrderChange> = {}): WorkOrderChange => ({
  workOrderId: 12n,
  status: 1,
  needsReview: false,
  rowVersion: 3,
  teamId: null,
  leaderUserId: null,
  change: 'statusChanged',
  ...over,
});

function recordingRealtime() {
  const sent: { rooms: string[]; event: unknown; payload: unknown }[] = [];
  const target = (rooms: string[]) => ({
    to: (room: string) => target([...rooms, room]),
    emit: (event: unknown, payload: unknown) => sent.push({ rooms, event, payload }),
  });
  const realtime = { bus: { to: (room: string) => target([room]) } } as unknown as RealtimeGateway;
  return { realtime, sent };
}

const failingRealtime = (failure: unknown) =>
  ({ bus: { to: () => { throw failure; } } }) as unknown as RealtimeGateway;

describe('emitWorkOrderChanged', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does nothing without a realtime bus', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    expect(() => emitWorkOrderChanged({ bus: null } as unknown as RealtimeGateway, change())).not.toThrow();
    expect(warn).not.toHaveBeenCalled();
  });

  it('pushes to tracking, plus the team and leader rooms when the work order has them', () => {
    const { realtime, sent } = recordingRealtime();

    emitWorkOrderChanged(realtime, change());
    emitWorkOrderChanged(realtime, change({ workOrderId: 13n, teamId: 5n, leaderUserId: 9n, needsReview: true, change: 'updated' }));

    expect(sent).toEqual([
      {
        rooms: ['tracking'],
        event: WORKORDER_CHANGED,
        payload: { workOrderId: '12', status: 1, needsReview: false, rowVersion: 3, change: 'statusChanged' },
      },
      {
        rooms: ['tracking', 'team:5', 'user:9'],
        event: WORKORDER_CHANGED,
        payload: { workOrderId: '13', status: 1, needsReview: true, rowVersion: 3, change: 'updated' },
      },
    ]);
  });

  it('logs a failed push instead of throwing, whatever was thrown', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    emitWorkOrderChanged(failingRealtime(new Error('adapter offline')), change());
    emitWorkOrderChanged(failingRealtime('redis closed'), change({ workOrderId: 14n }));

    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      'Failed to push workorder:changed for work order 12: adapter offline',
      'Failed to push workorder:changed for work order 14: redis closed',
    ]);
  });
});
