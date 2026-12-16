import { Module } from '@nestjs/common';
import { SecurityNotifier } from './security-notifier';
import { TeamJobNotifier } from './team-job-notifier';

@Module({
  providers: [TeamJobNotifier, SecurityNotifier],
  exports: [TeamJobNotifier, SecurityNotifier],
})
export class NotificationsWriterModule {}
