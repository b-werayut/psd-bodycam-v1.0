import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../../../common/auth/public.decorator';
import { ApiErrorResponses } from '../../../common/http/error-response.dto';
import { ParseBigIntPipe } from '../../../common/pipes/parse-bigint.pipe';
import { RateLimit } from '../../../common/rate-limit/rate-limit.decorator';
import { ActivationService } from './activation.service';
import {
  ActivationInstallationDto,
  ActivationRequestDto,
  ActivationRequestedDto,
  ActivationStatusDto,
  ActivationTicketDto,
  ActivationVerifyDto,
} from './dto/activation.dto';
import { PasswordResetRequestDto, PasswordResetRequestedDto, PasswordResetVerifyDto } from './dto/password-reset.dto';
import { PasswordResetService } from './password-reset.service';

@ApiTags('auth')
@Controller('auth')
export class SelfServiceController {
  constructor(
    private readonly passwordReset: PasswordResetService,
    private readonly activation: ActivationService,
  ) {}

  @Public()
  @RateLimit('auth-self-service')
  @Post('password-reset/request')
  @HttpCode(200)
  @ApiOkResponse({ type: PasswordResetRequestedDto, description: 'ส่งรหัส 4 หลักทาง push ไปทุกเครื่องที่ผูกอยู่' })
  @ApiErrorResponses({
    400: 'VALIDATION_FAILED · SELF_SERVICE_INVALID',
    409: 'NO_BOUND_DEVICE',
    423: 'SELF_SERVICE_LOCKED',
    429: 'CODE_RATE_LIMITED · TOO_MANY_REQUESTS',
  })
  requestPasswordReset(@Body() dto: PasswordResetRequestDto) {
    return this.passwordReset.request(dto);
  }

  @Public()
  @RateLimit('auth-self-service')
  @Post('password-reset/verify')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'ตั้งรหัสผ่านใหม่แล้ว เครื่องที่ผูกอยู่ยังใช้ได้' })
  @ApiErrorResponses({
    400: 'VALIDATION_FAILED · CODE_INVALID',
    410: 'CODE_EXPIRED',
    429: 'TOO_MANY_REQUESTS',
  })
  async verifyPasswordReset(@Body() dto: PasswordResetVerifyDto): Promise<void> {
    await this.passwordReset.verify(dto);
  }

  @Public()
  @RateLimit('auth-self-service')
  @Post('activation/request')
  @HttpCode(200)
  @ApiOkResponse({ type: ActivationRequestedDto, description: 'บัญชีที่ยังไม่เปิดใช้งาน รอผู้ดูแลอนุมัติ' })
  @ApiErrorResponses({ 400: 'VALIDATION_FAILED · SELF_SERVICE_INVALID', 423: 'SELF_SERVICE_LOCKED', 429: 'CODE_RATE_LIMITED · TOO_MANY_REQUESTS' })
  requestActivation(@Body() dto: ActivationRequestDto) {
    return this.activation.request(dto);
  }

  @Public()
  @RateLimit('auth-pin')
  @Get('activation/:requestId')
  @ApiOkResponse({ type: ActivationStatusDto })
  @ApiErrorResponses({ 400: 'VALIDATION_FAILED', 404: 'NOT_FOUND', 429: 'TOO_MANY_REQUESTS' })
  activationStatus(@Param('requestId', ParseBigIntPipe) requestId: bigint, @Query() query: ActivationInstallationDto) {
    return this.activation.status(requestId, query.installationId);
  }

  @Public()
  @RateLimit('auth-self-service')
  @Post('activation/verify')
  @HttpCode(200)
  @ApiOkResponse({ type: ActivationTicketDto })
  @ApiErrorResponses({ 400: 'VALIDATION_FAILED · CODE_INVALID', 410: 'CODE_EXPIRED', 429: 'TOO_MANY_REQUESTS' })
  verifyActivation(@Body() dto: ActivationVerifyDto) {
    return this.activation.verify(dto);
  }

  @Public()
  @RateLimit('auth-self-service')
  @Post('activation/:requestId/resend')
  @HttpCode(200)
  @ApiOkResponse({ type: ActivationRequestedDto, description: 'คำขอใหม่แทนคำขอเดิม ใช้ requestId ใหม่ตอน verify' })
  @ApiErrorResponses({
    400: 'VALIDATION_FAILED',
    404: 'NOT_FOUND',
    409: 'ACTIVATION_REQUEST_STATE_CONFLICT',
    429: 'CODE_RATE_LIMITED · TOO_MANY_REQUESTS',
  })
  resendActivation(@Param('requestId', ParseBigIntPipe) requestId: bigint, @Body() dto: ActivationInstallationDto) {
    return this.activation.resend(requestId, dto.installationId);
  }
}
