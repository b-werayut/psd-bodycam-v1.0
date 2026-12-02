import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Audit } from '../../common/audit/audit.decorator';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { TeamScoped } from '../../common/auth/team-scoped.decorator';
import { ApiErrorResponses } from '../../common/http/error-response.dto';
import { PushTokenListDto, RegisteredPushTokenDto } from './dto/notification.dto';
import { RegisterPushTokenDto } from './dto/register-push-token.dto';
import { PushTokensService } from './push-tokens.service';

@ApiTags('notifications')
@ApiBearerAuth()
@ApiErrorResponses({ 401: 'UNAUTHORIZED', 403: 'FORBIDDEN' })
@Controller('notifications/push-tokens')
@TeamScoped()
@RequirePermission('notifications:read')
export class PushTokensController {
  constructor(private readonly tokens: PushTokensService) {}

  @Post()
  @Audit('REGISTER_PUSH_TOKEN', 'PushTokens')
  @ApiCreatedResponse({ type: RegisteredPushTokenDto })
  @ApiErrorResponses({ 404: 'USER_DEVICE_NOT_FOUND (installationId ไม่ใช่เครื่องที่ login อยู่)' })
  register(@CurrentUser() user: AuthUser, @Body() dto: RegisterPushTokenDto): Promise<RegisteredPushTokenDto> {
    return this.tokens.register(user.id, dto);
  }

  @Get()
  @ApiOkResponse({ type: PushTokenListDto })
  list(@CurrentUser() user: AuthUser): Promise<PushTokenListDto> {
    return this.tokens.list(user.id);
  }

  @Delete(':token')
  @HttpCode(204)
  @Audit('REVOKE_PUSH_TOKEN', 'PushTokens')
  @ApiNoContentResponse()
  @ApiErrorResponses({ 404: 'PUSH_TOKEN_NOT_FOUND' })
  async revoke(@CurrentUser() user: AuthUser, @Param('token') token: string): Promise<void> {
    await this.tokens.revoke(user.id, token);
  }
}
