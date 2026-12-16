import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../../../common/auth/public.decorator';
import { ApiErrorResponses } from '../../../common/http/error-response.dto';
import { RateLimit } from '../../../common/rate-limit/rate-limit.decorator';
import { SetupPasswordDto } from './dto/setup-password.dto';
import { SetupCodeService } from './setup-code.service';

@ApiTags('auth')
@Controller('auth')
export class SetupPasswordController {
  constructor(private readonly setupCodes: SetupCodeService) {}

  @Public()
  @RateLimit('auth-setup')
  @Post('setup-password')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'ตั้งรหัสผ่านแล้ว session เดิมของบัญชีถูกตัดทั้งหมด' })
  @ApiErrorResponses({ 400: 'VALIDATION_FAILED · SETUP_CODE_INVALID', 429: 'TOO_MANY_REQUESTS' })
  async setupPassword(@Body() dto: SetupPasswordDto): Promise<void> {
    await this.setupCodes.setPassword(dto);
  }
}
