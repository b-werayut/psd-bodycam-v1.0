import { Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Audit } from '../../common/audit/audit.decorator';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { TeamScoped } from '../../common/auth/team-scoped.decorator';
import { ApiErrorResponses } from '../../common/http/error-response.dto';
import {
  NotificationPageDto,
  ReadAllNotificationsDto,
  ReadNotificationDto,
  UnreadCountDto,
} from './dto/notification.dto';
import { QueryNotificationsDto } from './dto/query-notifications.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@ApiBearerAuth()
@ApiErrorResponses({ 401: 'UNAUTHORIZED', 403: 'FORBIDDEN' })
@Controller('notifications')
@TeamScoped()
@RequirePermission('notifications:read')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOkResponse({ type: NotificationPageDto })
  list(@CurrentUser() user: AuthUser, @Query() query: QueryNotificationsDto): Promise<NotificationPageDto> {
    return this.notifications.list(user.id, query);
  }

  @Get('unread-count')
  @ApiOkResponse({ type: UnreadCountDto })
  unreadCount(@CurrentUser() user: AuthUser): Promise<UnreadCountDto> {
    return this.notifications.unreadCount(user.id);
  }

  @Patch(':id/read')
  @Audit('READ_NOTIFICATION', 'Notifications')
  @ApiOkResponse({ type: ReadNotificationDto })
  @ApiErrorResponses({ 404: 'NOTIFICATION_NOT_FOUND' })
  read(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<ReadNotificationDto> {
    return this.notifications.markRead(user.id, id);
  }

  @Post('read-all')
  @HttpCode(200)
  @Audit('READ_ALL_NOTIFICATIONS', 'Notifications')
  @ApiOkResponse({ type: ReadAllNotificationsDto })
  readAll(@CurrentUser() user: AuthUser): Promise<ReadAllNotificationsDto> {
    return this.notifications.markAllRead(user.id);
  }
}
