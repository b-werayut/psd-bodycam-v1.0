import { Controller, Get } from '@nestjs/common';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('overview')
  @RequirePermission('dashboard:view')
  overview() {
    return this.dashboard.overview();
  }
}
