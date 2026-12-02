import { Module } from '@nestjs/common';
import { AlertPublisher } from './alert-publisher.service';
import { AlertWriterService } from './alert-writer.service';
import { AlertsController } from './alerts.controller';
import { AlertsService } from './alerts.service';

@Module({
  controllers: [AlertsController],
  providers: [AlertPublisher, AlertWriterService, AlertsService],
  exports: [AlertPublisher, AlertWriterService],
})
export class AlertsModule {}
