import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../../../common/auth/public.decorator';
import { ApiErrorResponses } from '../../../common/http/error-response.dto';
import { RateLimit } from '../../../common/rate-limit/rate-limit.decorator';
import { SetupCodeRequestDto } from './dto/setup-code-request.dto';
import { SetupPasswordDto } from './dto/setup-password.dto';
import { SetupCodeRequestService } from './setup-code-request.service';
import { SetupCodeService } from './setup-code.service';

@ApiTags('auth')
@Controller('auth')
export class SetupPasswordController {
  constructor(
    private readonly setupCodes: SetupCodeService,
    private readonly requests: SetupCodeRequestService,
  ) {}

  @Public()
  @RateLimit('auth-setup')
  @Post('setup-password')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'ตั้งรหัสผ่านแล้ว session เดิมของบัญชีถูกตัดทั้งหมด' })
  @ApiErrorResponses({ 400: 'VALIDATION_FAILED · SETUP_CODE_INVALID', 429: 'TOO_MANY_REQUESTS' })
  async setupPassword(@Body() dto: SetupPasswordDto): Promise<void> {
    await this.setupCodes.setPassword(dto);
  }

  @Public()
  @RateLimit('auth-setup-request')
  @Post('setup-code-request')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'ตอบเหมือนกันทุกกรณี ถ้าเป็นบัญชีผู้ใช้เว็บที่ใช้งานอยู่ ผู้ดูแลระบบจะได้รับแจ้ง' })
  @ApiErrorResponses({ 400: 'VALIDATION_FAILED', 429: 'TOO_MANY_REQUESTS' })
  async requestSetupCode(@Body() dto: SetupCodeRequestDto): Promise<void> {
    await this.requests.request(dto.username);
  }
}
