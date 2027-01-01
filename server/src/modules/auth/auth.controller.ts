import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiExtraModels, ApiHeader, ApiNoContentResponse, ApiOkResponse, ApiTags, getSchemaPath } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Audit } from '../../common/audit/audit.decorator';
import { bearerToken } from '../../common/auth/access-token';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { LoginOnly } from '../../common/auth/login-only.decorator';
import { Public } from '../../common/auth/public.decorator';
import { TeamScoped } from '../../common/auth/team-scoped.decorator';
import { AppException } from '../../common/errors/app-exception';
import { ApiErrorResponses } from '../../common/http/error-response.dto';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { GUIDE_COOKIE, guideCookieOptions } from '../camera-guide/guide-cookie';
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
import { isBindingRequired, type BindingRequired } from './device-binding/binding-required';
import { BindingRequiredDto } from './device-binding/dto/binding-required.dto';

const REFRESH_HEADER_DOC = {
  name: 'x-refresh-token',
  required: false,
  description: 'refresh token ของแอปมือถือ (แทน cookie ของเว็บ) · ส่งทาง body { refreshToken } ก็ได้',
};

const LOGIN_RESPONSE = { oneOf: [{ $ref: getSchemaPath(AuthTokensDto) }, { $ref: getSchemaPath(BindingRequiredDto) }] };
const LOGIN_RESPONSE_DOC = 'เว็บ: AuthTokensDto (refresh อยู่ใน cookie) · แอปมือถือ (ส่ง device): BindingRequiredDto แล้วเรียก POST /auth/device-binding';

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
  @ApiExtraModels(AuthTokensDto, BindingRequiredDto)
  @ApiOkResponse({ schema: LOGIN_RESPONSE, description: LOGIN_RESPONSE_DOC })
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
  @ApiExtraModels(AuthTokensDto, BindingRequiredDto)
  @ApiOkResponse({ schema: LOGIN_RESPONSE, description: LOGIN_RESPONSE_DOC })
  @ApiErrorResponses({
    401: 'id_token ไม่ผ่าน หรือไม่พบบัญชีที่ผูกกับ Microsoft นี้',
    403: 'MOBILE_ROLE_NOT_ALLOWED · SSO_DISABLED_FOR_USER',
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
  @ApiErrorResponses({ 401: 'REFRESH_INVALID · DEVICE_REVOKED · DEVICE_SESSION_REVOKED · REFRESH_RACE', 423: 'DEVICE_PIN_LOCKED', 429: 'TOO_MANY_REQUESTS' })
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
    if (source?.mode === 'cookie' && (await this.auth.isSessionOfAnotherAccount(source.raw, bearerToken(req.headers)))) return;
    await this.auth.logout(source?.raw);
    if (source?.mode === 'body') return;
    this.clearWebCookies(res);
  }

  @LoginOnly()
  @Get('me')
  @TeamScoped('any')
  @ApiBearerAuth()
  @ApiOkResponse({ type: AuthUserDto })
  @ApiErrorResponses({ 401: 'UNAUTHORIZED' })
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  @LoginOnly()
  @Post('change-password')
  @TeamScoped('any')
  @Audit('CHANGE_PASSWORD', 'Users')
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiHeader(REFRESH_HEADER_DOC)
  @ApiNoContentResponse()
  @ApiErrorResponses({
    400: 'PASSWORD_NOT_SET · INVALID_CURRENT_PASSWORD',
    401: 'UNAUTHORIZED',
    423: 'ACCOUNT_LOCKED_TEMPORARY',
  })
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body() dto: ChangePasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.changePassword(user, dto.oldPassword, dto.newPassword, readRefreshToken(req)?.raw);
    if (!user.userDeviceId) this.clearWebCookies(res);
  }

  private clearWebCookies(res: Response): void {
    res.clearCookie(REFRESH_COOKIE, refreshCookieOptions(process.env));
    res.clearCookie(GUIDE_COOKIE, guideCookieOptions(process.env));
  }

  private issue(res: Response, signedIn: SignedIn | BindingRequired, mode: RefreshTokenSource['mode']) {
    if (isBindingRequired(signedIn)) return signedIn;
    if (mode === 'body') {
      const { accessToken, refreshToken, user } = signedIn;
      return { accessToken, refreshToken, user };
    }
    res.cookie(REFRESH_COOKIE, signedIn.refreshToken, refreshCookieOptions(process.env));
    return { accessToken: signedIn.accessToken, user: signedIn.user };
  }
}
