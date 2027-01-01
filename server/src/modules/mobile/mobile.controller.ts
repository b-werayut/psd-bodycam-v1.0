import { Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Audit } from '../../common/audit/audit.decorator';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { LoginOnly } from '../../common/auth/login-only.decorator';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { TeamScoped } from '../../common/auth/team-scoped.decorator';
import { ApiErrorResponses } from '../../common/http/error-response.dto';
import { CameraGuideService } from '../camera-guide/camera-guide.service';
import { CameraGuideTicketDto } from '../camera-guide/dto/camera-guide-ticket.dto';
import { MobileJobDetailDto, MobileJobPageDto } from './dto/mobile-job.dto';
import { MobileMeDto } from './dto/mobile-me.dto';
import { QueryMobileJobsDto } from './dto/query-mobile-jobs.dto';
import { MobileService } from './mobile.service';

@ApiTags('mobile')
@ApiBearerAuth()
@ApiErrorResponses({ 401: 'UNAUTHORIZED', 403: 'FORBIDDEN (บัญชีที่ไม่ใช่หัวหน้าทีม)' })
@Controller('mobile')
@TeamScoped()
export class MobileController {
  constructor(
    private readonly mobile: MobileService,
    private readonly guide: CameraGuideService,
  ) {}

  @Get('me')
  @LoginOnly()
  @ApiOkResponse({ type: MobileMeDto })
  me(@CurrentUser() user: AuthUser): Promise<MobileMeDto> {
    return this.mobile.me(user);
  }

  @Get('jobs')
  @RequirePermission('work-orders:read')
  @ApiOkResponse({ type: MobileJobPageDto })
  jobs(@CurrentUser() user: AuthUser, @Query() query: QueryMobileJobsDto): Promise<MobileJobPageDto> {
    return this.mobile.jobs(user, query);
  }

  @Get('jobs/:id')
  @RequirePermission('work-orders:read')
  @Audit('VIEW_WORK_ORDER', 'WorkOrders')
  @ApiOkResponse({ type: MobileJobDetailDto })
  @ApiErrorResponses({ 404: 'NOT_FOUND (ไม่มีใบงานนี้ หรือไม่ใช่ใบงานของทีม)' })
  job(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<MobileJobDetailDto> {
    return this.mobile.job(user, id);
  }

  @Post('camera-guide/ticket')
  @RequirePermission('devices:read')
  @Audit('OPEN_CAMERA_GUIDE', 'CameraGuide')
  @ApiCreatedResponse({ type: CameraGuideTicketDto })
  cameraGuideTicket(@CurrentUser() user: AuthUser): CameraGuideTicketDto {
    return this.guide.phoneTicket(user);
  }
}
