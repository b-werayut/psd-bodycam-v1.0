import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { webResponseSchemas } from '../../bootstrap/web-response-openapi.generated';
import { Audit } from '../../common/audit/audit.decorator';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { QueryWorkOrdersDto } from './dto/query-work-orders.dto';
import { WorkOrdersService } from './work-orders.service';
import { holdsPermission } from '../../common/auth/permission-catalog';

@ApiTags('work-orders')
@ApiBearerAuth()
@Controller('work-orders')
export class WorkOrdersController {
  constructor(private readonly workOrders: WorkOrdersService) {}

  @Get()
  @RequirePermission('work-orders:read')
  @ApiOkResponse({ schema: webResponseSchemas.workOrderList })
  list(@Query() query: QueryWorkOrdersDto, @CurrentUser() user: AuthUser) {
    return this.workOrders.list(user, query);
  }

  @Get(':id')
  @RequirePermission('work-orders:read')
  @Audit('VIEW_WORK_ORDER', 'WorkOrders')
  @ApiOkResponse({ schema: webResponseSchemas.workOrderDetail })
  detail(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    const fullBooking = holdsPermission(user, 'booking:read');
    return this.workOrders.detail(user, id, fullBooking);
  }

  @Get(':id/events')
  @RequirePermission('work-orders:read')
  @ApiOkResponse({ schema: webResponseSchemas.workOrderEvents })
  events(@Param('id') id: string) {
    return this.workOrders.events(id);
  }

  @Get(':id/cameras')
  @RequirePermission('work-orders:read')
  @ApiOkResponse({ schema: webResponseSchemas.workOrderCameras })
  async cameras(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return { data: await this.workOrders.cameras(user, id) };
  }
}
