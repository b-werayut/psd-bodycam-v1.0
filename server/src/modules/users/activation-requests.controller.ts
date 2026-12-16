import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { Audit } from '../../common/audit/audit.decorator';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { ApiErrorResponses } from '../../common/http/error-response.dto';
import { ParseBigIntPipe } from '../../common/pipes/parse-bigint.pipe';
import { ActivationRequestsService } from './activation-requests.service';

type AuditTarget = { id: string };

@ApiTags('users')
@ApiBearerAuth()
@Controller('users/activation-requests')
export class ActivationRequestsController {
  constructor(private readonly requests: ActivationRequestsService) {}

  @Get()
  @RequirePermission('users:manage')
  list() {
    return this.requests.list();
  }

  @Post(':id/approve')
  @RequirePermission('users:manage')
  @Audit('APPROVE_ACTIVATION', 'Users')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'ส่งรหัส 4 หลัก (อายุ 30 นาที) ทาง push ไปเครื่องที่ขอ' })
  @ApiErrorResponses({ 404: 'NOT_FOUND', 409: 'ACTIVATION_REQUEST_STATE_CONFLICT' })
  async approve(@CurrentUser() actor: AuthUser, @Param('id', ParseBigIntPipe) id: bigint): Promise<AuditTarget> {
    return { id: String(await this.requests.approve(actor.id, id)) };
  }

  @Post(':id/reject')
  @RequirePermission('users:manage')
  @Audit('REJECT_ACTIVATION', 'Users')
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiErrorResponses({ 404: 'NOT_FOUND', 409: 'ACTIVATION_REQUEST_STATE_CONFLICT' })
  async reject(@CurrentUser() actor: AuthUser, @Param('id', ParseBigIntPipe) id: bigint): Promise<AuditTarget> {
    return { id: String(await this.requests.reject(actor.id, id)) };
  }
}
