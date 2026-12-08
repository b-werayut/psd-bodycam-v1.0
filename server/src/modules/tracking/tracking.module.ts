import { Module } from '@nestjs/common';
import { DevicesModule } from '../devices/devices.module';
import { MobileModule } from '../mobile/mobile.module';
import { GpsIngestService } from './gps-ingest.service';
import { TrackingController } from './tracking.controller';
import { TrackingReadService } from './tracking-read.service';

@Module({
  imports: [DevicesModule, MobileModule],
  controllers: [TrackingController],
  providers: [GpsIngestService, TrackingReadService],
  exports: [GpsIngestService],
})
export class TrackingModule {}
