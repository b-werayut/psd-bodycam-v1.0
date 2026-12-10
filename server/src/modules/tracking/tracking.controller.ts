import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { webResponseSchemas } from '../../bootstrap/web-response-openapi.generated';
import { Audit } from '../../common/audit/audit.decorator';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { ParseBigIntPipe } from '../../common/pipes/parse-bigint.pipe';
import { QueryHistoryDto } from './dto/query-history.dto';
import { parseHistoryRange, parseTimeRange } from './history-range';
import { TrackingReadService } from './tracking-read.service';

@ApiTags('tracking')
@ApiBearerAuth()
@Controller('tracking')
export class TrackingController {
  constructor(private readonly tracking: TrackingReadService) {}

  @Get('positions')
  @RequirePermission('tracking:view')
  @ApiOkResponse({ schema: webResponseSchemas.trackingPositions })
  positions() {
    return this.tracking.positions();
  }

  @Get('devices/:id/history')
  @RequirePermission('tracking:history')
  @Audit('VIEW_GPS_HISTORY', 'Devices')
  @ApiOkResponse({ schema: webResponseSchemas.trackingHistory })
  history(@Param('id', ParseBigIntPipe) id: bigint, @Query() query: QueryHistoryDto) {
    const { from, to } = parseHistoryRange(query.from, query.to);
    return this.tracking.deviceHistory(id, from, to);
  }

  @Get('devices/:id/last-fix')
  @RequirePermission('tracking:history')
  @ApiOkResponse({ schema: webResponseSchemas.trackingLastFix })
  lastFix(@Param('id', ParseBigIntPipe) id: bigint, @Query() query: QueryHistoryDto) {
    const { from, to } = parseTimeRange(query.from, query.to);
    return this.tracking.lastFix(id, from, to);
  }
}
