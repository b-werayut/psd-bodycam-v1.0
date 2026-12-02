import { Module } from '@nestjs/common';
import { NotificationPushService } from './notification-push.service';
import { NotificationPushWorker } from './notification-push.worker';
import { PushSweepJob } from './push-sweep.job';

@Module({
  providers: [NotificationPushService, NotificationPushWorker, PushSweepJob],
})
export class NotificationPushWorkerModule {}
