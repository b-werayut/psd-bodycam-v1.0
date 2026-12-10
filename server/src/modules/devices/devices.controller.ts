import { Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { Audit } from '../../common/audit/audit.decorator';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { DeviceSyncService } from './device-sync.service';
import { DevicesService } from './devices.service';
import { QueryDevicesDto } from './dto/query-devices.dto';

@Controller('devices')
export class DevicesController {
  constructor(
    private readonly devices: DevicesService,
    private readonly sync: DeviceSyncService,
  ) {}

  @Get()
  @RequirePermission('devices:read')
  list(@Query() query: QueryDevicesDto) {
    return this.devices.list(query);
  }

  @Post('sync')
  @HttpCode(200)
  @RequirePermission('org:manage')
  @Audit('SYNC_DEVICES', 'Devices')
  syncNow() {
    return this.sync.syncNow();
  }
}
