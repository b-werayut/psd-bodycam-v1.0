import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { PushTokensController } from './push-tokens.controller';
import { PushTokensService } from './push-tokens.service';

@Module({
  controllers: [NotificationsController, PushTokensController],
  providers: [NotificationsService, PushTokensService],
})
export class NotificationsModule {}
