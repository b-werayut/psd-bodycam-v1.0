import { describe, expect, it, vi } from 'vitest';
import type { BroadcastBus } from '../../common/realtime-bus/realtime-bus.types';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import { TeamGpsPublisher } from './team-gps.publisher';
import type { TeamScopeService } from './team-scope.service';

function recordingBus() {
  const emits: [string, string, unknown][] = [];
  const bus: BroadcastBus = {
    to: (room) => ({
      emit: (event, payload) => { emits.push([room, event, payload]); },
      to: (nextRoom) => bus.to(nextRoom),
    }),
  };
  return { bus, emits };
}

describe('TeamGpsPublisher', () => {
  it.each([
    { reason: 'there is no broadcast bus', withBus: false, points: [{ deviceId: '1' }] },
    { reason: 'there are no points', withBus: true, points: [] },
  ])('asks for no scope and sends nothing when $reason', async ({ withBus, points }) => {
    const { bus, emits } = recordingBus();
    const cameraIdsOfLeadersWith = vi.fn();
    const publisher = new TeamGpsPublisher(
      { cameraIdsOfLeadersWith } as unknown as TeamScopeService,
      { bus: withBus ? bus : null } as RealtimeGateway,
    );

    await publisher.publish(points);

    expect(cameraIdsOfLeadersWith).not.toHaveBeenCalled();
    expect(emits).toEqual([]);
  });

  it('sends each team leader only the points of cameras in their scope', async () => {
    const { bus, emits } = recordingBus();
    const cameraIdsOfLeadersWith = vi.fn().mockResolvedValue(new Map([[7n, [1n]], [8n, [3n]]]));
    const publisher = new TeamGpsPublisher(
      { cameraIdsOfLeadersWith } as unknown as TeamScopeService,
      { bus } as RealtimeGateway,
    );

    await publisher.publish([{ deviceId: '1' }, { deviceId: '2' }]);

    expect(cameraIdsOfLeadersWith).toHaveBeenCalledWith('tracking:view');
    expect(emits).toEqual([['user:7', 'gps:batch', { points: [{ deviceId: '1' }] }]]);
  });
});
