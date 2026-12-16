import { Module } from '@nestjs/common';
import { AuthCodePushService } from './auth-code-push.service';
import { NotificationPushService } from './notification-push.service';
import { NotificationPushWorker } from './notification-push.worker';
import { PushSweepJob } from './push-sweep.job';

@Module({
  providers: [NotificationPushService, AuthCodePushService, NotificationPushWorker, PushSweepJob],
})
export class NotificationPushWorkerModule {}
