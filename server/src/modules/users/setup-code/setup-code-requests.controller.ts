import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { Audit } from '../../../common/audit/audit.decorator';
import { RequirePermission } from '../../../common/auth/require-permission.decorator';
import { ApiErrorResponses } from '../../../common/http/error-response.dto';
import { ParseBigIntPipe } from '../../../common/pipes/parse-bigint.pipe';
import { SetupCodeRequestService } from './setup-code-request.service';

type AuditTarget = { id: string };

@ApiTags('users')
@ApiBearerAuth()
@Controller('users/setup-code-requests')
export class SetupCodeRequestsController {
  constructor(private readonly requests: SetupCodeRequestService) {}

  @Get()
  @RequirePermission('users:manage')
  list() {
    return this.requests.list();
  }

  @Post(':userId/dismiss')
  @RequirePermission('users:manage')
  @Audit('DISMISS_SETUP_CODE_REQUEST', 'Users')
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiErrorResponses({ 404: 'NOT_FOUND' })
  async dismiss(@Param('userId', ParseBigIntPipe) userId: bigint): Promise<AuditTarget> {
    return { id: String(await this.requests.dismiss(userId)) };
  }
}
