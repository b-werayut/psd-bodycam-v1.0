import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Audit } from '../../common/audit/audit.decorator';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { LoginOnly } from '../../common/auth/login-only.decorator';
import { Public } from '../../common/auth/public.decorator';
import { TeamScoped } from '../../common/auth/team-scoped.decorator';
import { AppException } from '../../common/errors/app-exception';
import { ApiErrorResponses } from '../../common/http/error-response.dto';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { AuthService, type SignedIn } from './auth.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { LoginDto } from './dto/login.dto';
import { isPasswordLoginEnabled } from './password-login.policy';
import { RefreshDto } from './dto/refresh.dto';
import { REFRESH_COOKIE, refreshCookieOptions } from './refresh-cookie';
import { readRefreshToken, type RefreshTokenSource } from './refresh-token-source';
import { AZURE_AD_CONFIG, publicAzureAdConfig, type AzureAdConfig } from './azure/azure-ad.config';
import { AzureLoginDto } from './dto/azure-login.dto';
import { AuthTokensDto, AuthUserDto } from './dto/auth-response.dto';

const REFRESH_HEADER_DOC = {
  name: 'x-refresh-token',
  required: false,
  description: 'refresh token ของแอปมือถือ (แทน cookie ของเว็บ) · ส่งทาง body { refreshToken } ก็ได้',
};

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(AZURE_AD_CONFIG) private readonly azure: AzureAdConfig,
  ) {}

  @Public()
  @Get('config')
  config() {
    return {
      sso: publicAzureAdConfig(this.azure),
      passwordLogin: { enabled: isPasswordLoginEnabled(process.env) },
    };
  }

  @Public()
  @RateLimit('auth-login')
  @Post('login')
  @HttpCode(200)
  @ApiOkResponse({ type: AuthTokensDto, description: 'แอปมือถือส่ง device มาด้วย จะได้ refreshToken + device ใน body' })
  @ApiErrorResponses({
    401: 'INVALID_CREDENTIALS · ACCOUNT_DISABLED · ACCOUNT_LOCKED_TEMPORARY',
    403: 'PASSWORD_LOGIN_DISABLED · MOBILE_ROLE_NOT_ALLOWED (บัญชีเว็บ login จากแอปไม่ได้)',
    429: 'TOO_MANY_REQUESTS',
  })
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    if (!isPasswordLoginEnabled(process.env)) {
      throw new AppException(403, 'PASSWORD_LOGIN_DISABLED', 'ระบบเปิดให้เข้าสู่ระบบด้วยบัญชีองค์กร (Microsoft) เท่านั้น');
    }
    return this.issue(res, await this.auth.login(dto.username, dto.password, dto.device), dto.device ? 'body' : 'cookie');
  }

  @Public()
  @RateLimit('auth-sso')
  @Post('azure')
  @HttpCode(200)
  @ApiOkResponse({ type: AuthTokensDto })
  @ApiErrorResponses({
    401: 'id_token ไม่ผ่าน หรือไม่พบบัญชีที่ผูกกับ Microsoft นี้',
    403: 'MOBILE_ROLE_NOT_ALLOWED',
    429: 'TOO_MANY_REQUESTS',
  })
  async loginWithAzure(@Body() dto: AzureLoginDto, @Res({ passthrough: true }) res: Response) {
    return this.issue(res, await this.auth.loginWithAzure(dto.idToken, dto.device), dto.device ? 'body' : 'cookie');
  }

  @Public()
  @RateLimit('auth-refresh')
  @Post('refresh')
  @HttpCode(200)
  @ApiHeader(REFRESH_HEADER_DOC)
  @ApiOkResponse({ type: AuthTokensDto, description: 'refresh token หมุนทุกครั้ง: เก็บตัวใหม่แทนตัวเดิม' })
  @ApiErrorResponses({ 401: 'REFRESH_INVALID · DEVICE_REVOKED · REFRESH_RACE', 429: 'TOO_MANY_REQUESTS' })
  async refresh(@Req() req: Request, @Body() _dto: RefreshDto, @Res({ passthrough: true }) res: Response) {
    const source = readRefreshToken(req);
    if (!source) throw new AppException(401, 'REFRESH_INVALID', 'ไม่พบ session ให้เข้าสู่ระบบ');
    return this.issue(res, await this.auth.refresh(source.raw), source.mode);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  @ApiHeader(REFRESH_HEADER_DOC)
  @ApiNoContentResponse()
  async logout(@Req() req: Request, @Body() _dto: RefreshDto, @Res({ passthrough: true }) res: Response): Promise<void> {
    const source = readRefreshToken(req);
    await this.auth.logout(source?.raw);
    if (source?.mode === 'body') return;
    const { path, sameSite, secure, httpOnly } = refreshCookieOptions(process.env);
    res.clearCookie(REFRESH_COOKIE, { path, sameSite, secure, httpOnly });
  }

  @LoginOnly()
  @Get('me')
  @TeamScoped()
  @ApiBearerAuth()
  @ApiOkResponse({ type: AuthUserDto })
  @ApiErrorResponses({ 401: 'UNAUTHORIZED' })
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  @LoginOnly()
  @Post('change-password')
  @TeamScoped()
  @Audit('CHANGE_PASSWORD', 'Users')
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiHeader(REFRESH_HEADER_DOC)
  @ApiNoContentResponse()
  @ApiErrorResponses({ 400: 'PASSWORD_NOT_SET · INVALID_CURRENT_PASSWORD', 401: 'UNAUTHORIZED' })
  async changePassword(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto, @Req() req: Request) {
    await this.auth.changePassword(user.id, dto.oldPassword, dto.newPassword, readRefreshToken(req)?.raw);
  }

  private issue(res: Response, signedIn: SignedIn, mode: RefreshTokenSource['mode']) {
    if (mode === 'body') {
      const { accessToken, refreshToken, user, device } = signedIn;
      return device ? { accessToken, refreshToken, user, device } : { accessToken, refreshToken, user };
    }
    res.cookie(REFRESH_COOKIE, signedIn.refreshToken, refreshCookieOptions(process.env));
    return { accessToken: signedIn.accessToken, user: signedIn.user };
  }
}
