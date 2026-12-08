import { Injectable } from '@nestjs/common';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { userRoom } from '../realtime/realtime-rooms';
import { TeamScopeService } from './team-scope.service';

export const MOBILE_CAMERA_STATUS_CHANGED = 'mobile:camera-status-changed';

@Injectable()
export class TeamCameraStatusPublisher {
  constructor(
    private readonly scope: TeamScopeService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async publish(changedDeviceIds: readonly string[]): Promise<void> {
    const bus = this.realtime.bus;
    if (!bus || !changedDeviceIds.length) return;
    const changed = new Set(changedDeviceIds);
    for (const [userId, cameraIds] of await this.scope.cameraIdsOfLeadersWith('devices:read')) {
      if (cameraIds.some((id) => changed.has(String(id)))) bus.to(userRoom(userId)).emit(MOBILE_CAMERA_STATUS_CHANGED);
    }
  }
}
