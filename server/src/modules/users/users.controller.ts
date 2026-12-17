import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import { Audit } from '../../common/audit/audit.decorator';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { ApiErrorResponses } from '../../common/http/error-response.dto';
import { ParseBigIntPipe } from '../../common/pipes/parse-bigint.pipe';
import { RevokedDeviceDto, UserDeviceListDto } from '../auth/dto/auth-response.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { QueryUsersDto } from './dto/query-users.dto';
import { SetUserAccessDto } from './dto/set-user-access.dto';
import { SyncEntraUsersDto } from './dto/sync-entra-users.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { EntraUserSyncService } from './entra-user-sync.service';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly entraSync: EntraUserSyncService,
  ) {}

  @Get()
  @RequirePermission('users:read')
  list(@CurrentUser() actor: AuthUser, @Query() query: QueryUsersDto) {
    return this.users.list(actor, query);
  }

  @Get('entra-directory')
  @RequirePermission('users:manage')
  @Audit('LIST_ENTRA_USERS', 'Users')
  entraDirectory(@CurrentUser() actor: AuthUser) {
    return this.entraSync.sync(actor, { dryRun: true });
  }

  @Post('sync-entra')
  @HttpCode(200)
  @RequirePermission('users:manage')
  @Audit('SYNC_ENTRA_USERS', 'Users')
  syncEntra(@CurrentUser() actor: AuthUser, @Body() dto: SyncEntraUsersDto) {
    return this.entraSync.sync(actor, dto);
  }

  @Get(':id')
  @RequirePermission('users:read')
  findOne(@CurrentUser() actor: AuthUser, @Param('id', ParseBigIntPipe) id: bigint) {
    return this.users.findOne(actor, id);
  }

  @Post()
  @RequirePermission('users:manage')
  @Audit('CREATE_USER', 'Users')
  create(@CurrentUser() actor: AuthUser, @Body() dto: CreateUserDto) {
    return this.users.create(actor, dto);
  }

  @Patch(':id')
  @RequirePermission('users:manage')
  @Audit('UPDATE_USER', 'Users')
  update(@CurrentUser() actor: AuthUser, @Param('id', ParseBigIntPipe) id: bigint, @Body() dto: UpdateUserDto) {
    return this.users.update(actor, id, dto);
  }

  @Patch(':id/access')
  @RequirePermission('users:manage')
  @Audit('SET_USER_ACCESS', 'Users')
  setAccess(@CurrentUser() actor: AuthUser, @Param('id', ParseBigIntPipe) id: bigint, @Body() dto: SetUserAccessDto) {
    return this.users.setAccess(actor, id, dto.enabled);
  }

  @Post(':id/reset-access')
  @RequirePermission('users:manage')
  @Audit('RESET_MOBILE_ACCESS', 'Users')
  @HttpCode(200)
  resetAccess(@CurrentUser() actor: AuthUser, @Param('id', ParseBigIntPipe) id: bigint) {
    return this.users.resetMobileAccess(actor, id);
  }

  @Get(':id/devices')
  @RequirePermission('users:manage')
  @ApiOkResponse({ type: UserDeviceListDto })
  @ApiErrorResponses({ 400: 'MOBILE_ACCESS_NOT_APPLICABLE · VALIDATION_FAILED', 404: 'NOT_FOUND' })
  listDevices(@CurrentUser() actor: AuthUser, @Param('id', ParseBigIntPipe) id: bigint) {
    return this.users.listDevices(actor, id);
  }

  @Delete(':id/devices/:deviceId')
  @RequirePermission('users:manage')
  @Audit('REVOKE_USER_DEVICE', 'UserDevices', 'deviceId')
  @ApiOkResponse({ type: RevokedDeviceDto })
  @ApiErrorResponses({ 400: 'MOBILE_ACCESS_NOT_APPLICABLE · VALIDATION_FAILED', 404: 'NOT_FOUND · USER_DEVICE_NOT_FOUND' })
  revokeDevice(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseBigIntPipe) id: bigint,
    @Param('deviceId', ParseBigIntPipe) deviceId: bigint,
  ) {
    return this.users.revokeDevice(actor, id, deviceId);
  }

  @Post(':id/setup-code')
  @RequirePermission('users:manage')
  @Audit('ISSUE_SETUP_CODE', 'Users')
  @HttpCode(200)
  issueSetupCode(@CurrentUser() actor: AuthUser, @Param('id', ParseBigIntPipe) id: bigint) {
    return this.users.issueSetupCode(actor, id);
  }

  @Post(':id/unlock-self-service')
  @RequirePermission('users:manage')
  @Audit('UNLOCK_SELF_SERVICE', 'Users')
  @HttpCode(200)
  unlockSelfService(@CurrentUser() actor: AuthUser, @Param('id', ParseBigIntPipe) id: bigint) {
    return this.users.unlockSelfService(actor, id);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('users:manage')
  @Audit('DELETE_USER', 'Users')
  async remove(@CurrentUser() actor: AuthUser, @Param('id', ParseBigIntPipe) id: bigint): Promise<void> {
    await this.users.remove(actor, id);
  }
}
