import { Module } from '@nestjs/common';
import { SessionSweepService } from './session-sweep.service';

@Module({
  providers: [SessionSweepService],
})
export class SessionsModule {}
