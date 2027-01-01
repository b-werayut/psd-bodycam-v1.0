import { Controller, Get, Header, HttpCode, Post, Query, Redirect, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiFoundResponse, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Audit } from '../../common/audit/audit.decorator';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Public } from '../../common/auth/public.decorator';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { ApiErrorResponses } from '../../common/http/error-response.dto';
import { CameraGuideService } from './camera-guide.service';
import { GUIDE_COOKIE, GUIDE_PATH, guideCookieOptions, readGuideCookie } from './guide-cookie';

@ApiTags('camera-guide')
@Controller('camera-guide')
export class CameraGuideController {
  constructor(private readonly guide: CameraGuideService) {}

  @Post('session')
  @RequirePermission('devices:read')
  @Audit('OPEN_CAMERA_GUIDE', 'CameraGuide')
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiNoContentResponse({ description: 'ตั้ง cookie คู่มือกล้องให้เว็บ' })
  @ApiErrorResponses({ 401: 'UNAUTHORIZED', 403: 'FORBIDDEN' })
  openOnWeb(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response): void {
    setGuideCookie(res, this.guide.webCookie(user));
  }

  @Public()
  @Get('access')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'nginx ถามก่อนส่งไฟล์คู่มือทุกไฟล์' })
  @ApiErrorResponses({ 401: 'UNAUTHORIZED' })
  async access(@Req() req: Request): Promise<void> {
    await this.guide.assertOpened(readGuideCookie(req.headers.cookie));
  }

  @Public()
  @Get('open')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Redirect(GUIDE_PATH)
  @ApiFoundResponse({ description: 'ตั้ง cookie คู่มือกล้อง แล้วพาไปหน้าคู่มือ (เปิดใน WebView ของแอป)' })
  @ApiErrorResponses({ 401: 'CAMERA_GUIDE_TICKET_INVALID' })
  async openOnPhone(@Query('ticket') ticket: string | undefined, @Res({ passthrough: true }) res: Response): Promise<void> {
    setGuideCookie(res, await this.guide.phoneCookie(ticket));
  }
}

function setGuideCookie(res: Response, value: string): void {
  res.cookie(GUIDE_COOKIE, value, guideCookieOptions(process.env));
}
