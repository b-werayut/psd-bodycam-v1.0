import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Audit } from '../../../common/audit/audit.decorator';
import type { AuthUser } from '../../../common/auth/auth-user';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { LoginOnly } from '../../../common/auth/login-only.decorator';
import { Public } from '../../../common/auth/public.decorator';
import { TeamScoped } from '../../../common/auth/team-scoped.decorator';
import { ApiErrorResponses } from '../../../common/http/error-response.dto';
import { RateLimit } from '../../../common/rate-limit/rate-limit.decorator';
import { AuthTokensDto } from '../dto/auth-response.dto';
import { DeviceBindingService } from './device-binding.service';
import { BiometricLoginDto, EnableBiometricDto } from './dto/biometric.dto';
import { DeviceBindingDto } from './dto/device-binding.dto';
import { PinChallengeDto, PinChallengeResponseDto, PinChangeDto, PinLoginDto, PinResetDto, SignedRevokeDto } from './dto/pin.dto';
import { PinAuthService } from './pin-auth.service';
import type { SignedIn } from '../auth.service';

@ApiTags('auth')
@Controller('auth')
export class DeviceBindingController {
  constructor(
    private readonly binding: DeviceBindingService,
    private readonly pins: PinAuthService,
  ) {}

  @Public()
  @RateLimit('auth-binding')
  @Post('device-binding')
  @HttpCode(200)
  @ApiOkResponse({ type: AuthTokensDto, description: 'ผูกเครื่องแล้ว ได้ accessToken + refreshToken + device ใน body' })
  @ApiErrorResponses({
    400: 'VALIDATION_FAILED · PIN_TOO_WEAK',
    401: 'BINDING_TICKET_INVALID · DEVICE_REVOKED',
    404: 'USER_DEVICE_NOT_FOUND (replaceDeviceId)',
    409: 'DEVICE_LIMIT_REACHED (details.devices)',
    429: 'TOO_MANY_REQUESTS',
  })
  async bind(@Body() dto: DeviceBindingDto) {
    return tokensOf(await this.binding.bind(dto));
  }

  @Public()
  @RateLimit('auth-pin')
  @Post('device-binding/revoke')
  @HttpCode(204)
  @ApiNoContentResponse({
    description: 'ยกเลิกเครื่องของบัญชีเดียวกัน เซ็น device-revoke:<challenge>:<targetDeviceId> ด้วย recovery key ไม่ต้องใช้ PIN',
  })
  @ApiErrorResponses({
    400: 'VALIDATION_FAILED',
    401: 'PIN_CHALLENGE_INVALID · DEVICE_REVOKED · RECOVERY_KEY_INVALID',
    404: 'USER_DEVICE_NOT_FOUND',
    429: 'TOO_MANY_REQUESTS',
  })
  async revokeDevice(@Body() dto: SignedRevokeDto): Promise<void> {
    await this.pins.revokeWithRecoveryKey(dto);
  }

  @Public()
  @RateLimit('auth-pin')
  @Post('pin/challenge')
  @HttpCode(200)
  @ApiOkResponse({ type: PinChallengeResponseDto, description: 'deviceId ที่ไม่มีจริงก็ได้ challenge รูปแบบเดียวกัน' })
  @ApiErrorResponses({ 400: 'VALIDATION_FAILED', 429: 'TOO_MANY_REQUESTS' })
  challenge(@Body() dto: PinChallengeDto) {
    return this.pins.challenge(dto.deviceId);
  }

  @Public()
  @RateLimit('auth-pin')
  @Post('pin/login')
  @HttpCode(200)
  @ApiOkResponse({ type: AuthTokensDto })
  @ApiErrorResponses({
    400: 'VALIDATION_FAILED',
    401: 'PIN_CHALLENGE_INVALID · PIN_INVALID (details.remainingAttempts) · DEVICE_REVOKED',
    423: 'DEVICE_PIN_LOCKED',
    429: 'TOO_MANY_REQUESTS',
  })
  async pinLogin(@Body() dto: PinLoginDto) {
    return tokensOf(await this.pins.login(dto));
  }

  @Public()
  @RateLimit('auth-pin')
  @Post('biometric/challenge')
  @HttpCode(200)
  @ApiOkResponse({ type: PinChallengeResponseDto, description: 'challenge สำหรับเปิดใช้ biometric หรือเข้าแอปด้วย biometric key อายุ 60 วินาที' })
  @ApiErrorResponses({ 400: 'VALIDATION_FAILED', 429: 'TOO_MANY_REQUESTS' })
  biometricChallenge(@Body() dto: PinChallengeDto) {
    return this.pins.biometricChallenge(dto.deviceId);
  }

  @Public()
  @RateLimit('auth-pin')
  @Post('biometric/login')
  @HttpCode(200)
  @ApiOkResponse({ type: AuthTokensDto })
  @ApiErrorResponses({
    400: 'VALIDATION_FAILED',
    401: 'BIOMETRIC_CHALLENGE_INVALID · BIOMETRIC_NOT_ENABLED · DEVICE_REVOKED',
    423: 'DEVICE_PIN_LOCKED',
    429: 'TOO_MANY_REQUESTS',
  })
  async biometricLogin(@Body() dto: BiometricLoginDto) {
    return tokensOf(await this.pins.loginWithBiometric(dto));
  }

  @LoginOnly()
  @TeamScoped()
  @RateLimit('auth-pin')
  @Post('biometric/enable')
  @Audit('ENABLE_BIOMETRIC', 'UserDevices')
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiNoContentResponse({ description: 'เปิดใช้ biometric login สำหรับเครื่องที่ token กำลังใช้งานอยู่' })
  @ApiErrorResponses({
    400: 'VALIDATION_FAILED',
    401: 'BIOMETRIC_CHALLENGE_INVALID · PIN_INVALID · DEVICE_REVOKED',
    403: 'FORBIDDEN',
    423: 'DEVICE_PIN_LOCKED',
    429: 'TOO_MANY_REQUESTS',
  })
  async enableBiometric(@CurrentUser() user: AuthUser, @Body() dto: EnableBiometricDto): Promise<void> {
    await this.pins.enableBiometric(user.id, user.userDeviceId, dto, user.userDeviceSessionVersion);
  }

  @LoginOnly()
  @TeamScoped()
  @Post('biometric/disable')
  @Audit('DISABLE_BIOMETRIC', 'UserDevices')
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiNoContentResponse({ description: 'ปิด biometric login สำหรับเครื่องที่ token กำลังใช้งานอยู่' })
  @ApiErrorResponses({ 401: 'UNAUTHORIZED · DEVICE_REVOKED', 403: 'FORBIDDEN' })
  async disableBiometric(@CurrentUser() user: AuthUser): Promise<void> {
    await this.pins.disableBiometric(user.id, user.userDeviceId, user.userDeviceSessionVersion);
  }

  @LoginOnly()
  @Post('pin/change')
  @TeamScoped()
  @Audit('CHANGE_PIN', 'Users')
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiNoContentResponse()
  @ApiErrorResponses({
    400: 'VALIDATION_FAILED · PIN_TOO_WEAK',
    401: 'PIN_INVALID (details.remainingAttempts)',
    403: 'FORBIDDEN (token ไม่ได้มาจากเครื่องที่ผูก)',
    423: 'DEVICE_PIN_LOCKED',
  })
  async changePin(@CurrentUser() user: AuthUser, @Body() dto: PinChangeDto): Promise<void> {
    await this.pins.change(user.id, user.userDeviceId, dto, user.userDeviceSessionVersion);
  }

  @Public()
  @RateLimit('auth-self-service')
  @Post('pin/reset')
  @HttpCode(200)
  @ApiOkResponse({ type: AuthTokensDto, description: 'ตั้ง PIN ใหม่ ปลดล็อกเครื่อง แล้วเข้าระบบให้เลย' })
  @ApiErrorResponses({
    400: 'VALIDATION_FAILED · PIN_TOO_WEAK · SELF_SERVICE_INVALID',
    401: 'PIN_CHALLENGE_INVALID · DEVICE_REVOKED · RECOVERY_KEY_INVALID',
    423: 'SELF_SERVICE_LOCKED',
    429: 'TOO_MANY_REQUESTS',
  })
  async pinReset(@Body() dto: PinResetDto) {
    return tokensOf(await this.pins.reset(dto));
  }
}

function tokensOf({ accessToken, refreshToken, user, device }: SignedIn) {
  return { accessToken, refreshToken, user, device };
}
