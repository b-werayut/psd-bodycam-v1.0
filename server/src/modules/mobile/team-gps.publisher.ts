import { Injectable } from '@nestjs/common';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { userRoom } from '../realtime/realtime-rooms';
import { TeamScopeService } from './team-scope.service';

@Injectable()
export class TeamGpsPublisher {
  constructor(
    private readonly scope: TeamScopeService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async publish<T extends { deviceId: string }>(points: readonly T[]): Promise<void> {
    const bus = this.realtime.bus;
    if (!bus || !points.length) return;
    for (const [userId, cameraIds] of await this.scope.cameraIdsOfLeadersWith('tracking:view')) {
      const visible = new Set(cameraIds.map(String));
      const mine = points.filter((p) => visible.has(p.deviceId));
      if (mine.length) bus.to(userRoom(userId)).emit('gps:batch', { points: mine });
    }
  }
}
