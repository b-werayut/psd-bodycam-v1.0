import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Audit } from '../../common/audit/audit.decorator';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { LoginOnly } from '../../common/auth/login-only.decorator';
import { Public } from '../../common/auth/public.decorator';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { TeamScoped } from '../../common/auth/team-scoped.decorator';
import { ApiErrorResponses } from '../../common/http/error-response.dto';
import { LiveSessionDto, StopStreamDto } from './live-session.dto';
import { RecordingsQueryDto } from './recordings-query.dto';
import { StartLiveDto } from './start-live.dto';
import { StartPlaybackDto } from './start-playback.dto';
import { StreamingService } from './streaming.service';

@ApiTags('streams')
@ApiBearerAuth()
@Controller('streams')
export class StreamingController {
  constructor(private readonly streams: StreamingService) {}

  @Post('live')
  @TeamScoped()
  @HttpCode(200)
  @RequirePermission('streaming:view-live')
  @Audit('START_LIVE_STREAM', 'StreamingSessions')
  @ApiOkResponse({ type: LiveSessionDto })
  @ApiErrorResponses({
    401: 'UNAUTHORIZED',
    403: 'FORBIDDEN · STREAMING_DISABLED · DEVICE_STREAM_DISABLED',
    404: 'DEVICE_NOT_FOUND (รวมกล้องนอกทีมของหัวหน้าทีม)',
    429: 'STREAM_QUOTA_EXCEEDED',
    502: 'STREAM_START_FAILED',
  })
  start(@CurrentUser() user: AuthUser, @Body() input: StartLiveDto) { return this.streams.startLive(user, input.deviceCode, input.channel); }

  @Post('playback')
  @HttpCode(200)
  @RequirePermission('playback:view')
  @Audit('START_PLAYBACK', 'StreamingSessions')
  startPlayback(@CurrentUser() user: AuthUser, @Body() input: StartPlaybackDto) { return this.streams.startPlayback(user, input); }

  @Get('sessions')
  @TeamScoped()
  @LoginOnly()
  sessions(@CurrentUser() user: AuthUser) { return this.streams.mySessions(user); }

  @Get('recordings')
  @RequirePermission('playback:view')
  @Audit('SEARCH_RECORDINGS', 'Devices')
  recordings(@CurrentUser() user: AuthUser, @Query() query: RecordingsQueryDto) { return this.streams.searchRecordings(user, query); }

  @Post(':token/stop')
  @TeamScoped()
  @HttpCode(200)
  @LoginOnly()
  @Audit('STOP_LIVE_STREAM', 'StreamingSessions')
  @ApiOkResponse({ type: StopStreamDto })
  @ApiErrorResponses({ 401: 'UNAUTHORIZED', 404: 'STREAM_NOT_FOUND' })
  stop(@CurrentUser() user: AuthUser, @Param('token') token: string) { return this.streams.stop(user, token); }

  @Get([':token/playlist.m3u8', ':token/segment'])
  @Public()
  @ApiExcludeEndpoint()
  async media(@Param('token') token: string, @Query('s') sealed: string, @Headers('range') range: string | undefined, @Res() response: Response) {
    const media = await this.streams.media(token, sealed, range);
    response.status(media.status).set({ 'Content-Type': media.contentType, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    if (media.contentRange) response.set('Content-Range', media.contentRange);
    response.send(media.body);
  }
}
