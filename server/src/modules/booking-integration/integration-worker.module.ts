import { Module } from '@nestjs/common';
import { NotificationsWriterModule } from '../notifications/notifications-writer.module';
import { WorkOrdersWriterModule } from '../work-orders/work-orders-writer.module';
import { BookingInboxProcessor } from './processing/booking-inbox.processor';
import { BookingInboxWorker } from './processing/booking-inbox.worker';
import { InboxRetryJob } from './processing/inbox-retry.job';
import { BookingProjectionService } from './projection/booking-projection.service';

@Module({
  imports: [WorkOrdersWriterModule, NotificationsWriterModule],
  providers: [BookingProjectionService, BookingInboxProcessor, BookingInboxWorker, InboxRetryJob],
})
export class IntegrationWorkerModule {}
