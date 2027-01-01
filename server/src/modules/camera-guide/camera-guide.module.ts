import { Module } from '@nestjs/common';
import { CameraGuideController } from './camera-guide.controller';
import { CameraGuideService } from './camera-guide.service';

@Module({
  controllers: [CameraGuideController],
  providers: [CameraGuideService],
  exports: [CameraGuideService],
})
export class CameraGuideModule {}
