import { BadRequestException, Body, Controller, Get, Logger, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Audit } from '../../common/audit/audit.decorator';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Public } from '../../common/auth/public.decorator';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { ParseBigIntPipe } from '../../common/pipes/parse-bigint.pipe';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ListGpsExportsDto } from './dto/list-gps-exports.dto';
import { RequestGpsExportDto } from './dto/request-gps-export.dto';
import { sendExportFile } from '../evidence-export/export-download';
import { GpsExportService } from './gps-export.service';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@Controller('tracking/exports')
export class GpsExportController {
  private readonly logger = new Logger(GpsExportController.name);

  constructor(private readonly exports: GpsExportService) {}

  @Get('download')
  @Public()
  @RateLimit('gps-download')
  async download(@Query('ticket') ticket: string | undefined, @Res() res: Response): Promise<void> {
    if (!ticket) throw new BadRequestException('ลิงก์ดาวน์โหลดไม่ครบ');
    const file = await this.exports.openDownload(ticket);
    await sendExportFile(res, file, XLSX_TYPE, this.logger, 'GPS export');
  }

  @Get()
  @RequirePermission('tracking:export')
  list(@CurrentUser() user: AuthUser, @Query() query: ListGpsExportsDto) {
    return this.exports.listMine(user, query.page ?? 1, query.pageSize ?? 20);
  }

  @Post()
  @RequirePermission('tracking:export')
  @Audit('REQUEST_GPS_EXPORT', 'GpsExports')
  @RateLimit('gps-export')
  create(@CurrentUser() user: AuthUser, @Body() dto: RequestGpsExportDto) {
    return this.exports.request(user, dto);
  }

  @Get(':id')
  @RequirePermission('tracking:export')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseBigIntPipe) id: bigint) {
    return this.exports.get(user, id);
  }

  @Post(':id/download-ticket')
  @RequirePermission('tracking:export')
  @Audit('DOWNLOAD_GPS_EXPORT', 'GpsExports')
  ticket(@CurrentUser() user: AuthUser, @Param('id', ParseBigIntPipe) id: bigint) {
    return this.exports.issueTicket(user, id);
  }
}
