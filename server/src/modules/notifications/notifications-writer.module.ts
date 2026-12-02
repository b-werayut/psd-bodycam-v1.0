import { Module } from '@nestjs/common';
import { TeamJobNotifier } from './team-job-notifier';

@Module({
  providers: [TeamJobNotifier],
  exports: [TeamJobNotifier],
})
export class NotificationsWriterModule {}
