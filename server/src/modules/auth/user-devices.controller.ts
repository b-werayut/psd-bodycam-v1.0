import { Body, Controller, Delete, Get, Param, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Audit } from '../../common/audit/audit.decorator';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { LoginOnly } from '../../common/auth/login-only.decorator';
import { TeamScoped } from '../../common/auth/team-scoped.decorator';
import { ApiErrorResponses } from '../../common/http/error-response.dto';
import { RevokedDeviceDto, UserDeviceDto, UserDeviceListDto } from './dto/auth-response.dto';
import { UpdateUserDeviceDto } from './dto/update-user-device.dto';
import { UserDevicesService } from './user-devices.service';

@ApiTags('auth')
@ApiBearerAuth()
@ApiErrorResponses({ 401: 'UNAUTHORIZED' })
@Controller('auth/devices')
@LoginOnly()
@TeamScoped()
export class UserDevicesController {
  constructor(private readonly devices: UserDevicesService) {}

  @Get()
  @ApiOkResponse({ type: UserDeviceListDto })
  list(@CurrentUser() user: AuthUser) {
    return this.devices.list(user.id);
  }

  @Patch(':id')
  @Audit('UPDATE_USER_DEVICE', 'UserDevices')
  @ApiOkResponse({ type: UserDeviceDto })
  @ApiErrorResponses({ 404: 'USER_DEVICE_NOT_FOUND' })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateUserDeviceDto) {
    return this.devices.update(user.id, id, dto);
  }

  @Delete(':id')
  @Audit('REVOKE_USER_DEVICE', 'UserDevices')
  @ApiOkResponse({ type: RevokedDeviceDto, description: 'ตัด refresh token และ push token ของเครื่องนั้น' })
  @ApiErrorResponses({ 404: 'USER_DEVICE_NOT_FOUND' })
  revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.devices.revoke(user.id, id);
  }
}
