import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Audit } from '../../common/audit/audit.decorator';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { AlertsService } from './alerts.service';
import { QueryAlertsDto } from './dto/query-alerts.dto';

@Controller('alerts')
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Get()
  @RequirePermission('alerts:view')
  list(@Query() query: QueryAlertsDto, @CurrentUser() user: AuthUser) {
    return this.alerts.list(query, user);
  }

  @Get('counts')
  @RequirePermission('alerts:view')
  counts(@CurrentUser() user: AuthUser) {
    return this.alerts.counts(user);
  }

  @Post(':id/ack')
  @HttpCode(200)
  @RequirePermission('alerts:manage')
  @Audit('ACKNOWLEDGE_ALERT', 'Alerts')
  acknowledge(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.alerts.acknowledge(id, user);
  }

  @Post(':id/resolve')
  @HttpCode(200)
  @RequirePermission('alerts:manage')
  @Audit('RESOLVE_ALERT', 'Alerts')
  resolve(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.alerts.resolve(id, user);
  }
}
