import { Module } from '@nestjs/common';
import { DevicesModule } from '../devices/devices.module';
import { MobileController } from './mobile.controller';
import { MobileService } from './mobile.service';
import { TeamCameraStatusPublisher } from './team-camera-status.publisher';
import { TeamGpsPublisher } from './team-gps.publisher';
import { TeamScopeService } from './team-scope.service';

@Module({
  imports: [DevicesModule],
  controllers: [MobileController],
  providers: [TeamScopeService, MobileService, TeamGpsPublisher, TeamCameraStatusPublisher],
  exports: [TeamScopeService, TeamGpsPublisher, TeamCameraStatusPublisher],
})
export class MobileModule {}
