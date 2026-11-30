import { Module } from '@nestjs/common';
import { DeviceStatusModule } from '../device-status/device-status.module';
import { CameraStatusRefreshJob } from '../devices/camera-status-refresh.job';
import { DeviceSyncJob } from '../devices/device-sync.job';
import { DevicesModule } from '../devices/devices.module';
import { SessionsModule } from '../sessions/sessions.module';
import { GpsPollService } from './gps-poll.service';
import { PartitionMaintenanceJob } from './partition-maintenance.job';
import { TrackingModule } from './tracking.module';

@Module({
  imports: [DevicesModule, DeviceStatusModule, TrackingModule, SessionsModule],
  providers: [DeviceSyncJob, GpsPollService, PartitionMaintenanceJob, CameraStatusRefreshJob],
})
export class TrackingWorkerModule {}
