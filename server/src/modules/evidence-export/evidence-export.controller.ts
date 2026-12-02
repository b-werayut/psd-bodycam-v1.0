import { BadRequestException, Body, Controller, Get, Logger, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { getCorrelationId } from '../../common/context/request-context';
import { Audit } from '../../common/audit/audit.decorator';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Public } from '../../common/auth/public.decorator';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { ParseBigIntPipe } from '../../common/pipes/parse-bigint.pipe';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { RequestExportDto } from './dto/request-export.dto';
import { DownloadTicketDto } from './dto/download-ticket.dto';
import { EvidenceExportService } from './evidence-export.service';

@Controller('evidence-exports')
export class EvidenceExportController {
  private readonly logger = new Logger(EvidenceExportController.name);

  constructor(private readonly exports: EvidenceExportService) {}

  @Get('policy')
  @RequirePermission('evidence:export')
  policy() {
    return this.exports.policy();
  }

  @Get('download')
  @Public()
  @RateLimit('evidence-download')
  async download(@Query('ticket') ticket: string | undefined, @Res() res: Response): Promise<void> {
    if (!ticket) throw new BadRequestException('ลิงก์ดาวน์โหลดไม่ครบ');
    const file = await this.exports.openDownload(ticket);
    res.attachment(file.fileName);
    await new Promise<void>((resolve) => {
      res.sendFile(
        file.absolutePath,
        {
          dotfiles: 'allow',
          cacheControl: false,
          headers: {
            'Content-Type': 'video/mp4',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        },
        (err: (Error & { status?: number; statusCode?: number; headers?: Record<string, string> }) | undefined) => {
          if (err && !res.headersSent) {
            const status = err.status ?? err.statusCode ?? 404;
            this.logger.warn(`Evidence download failed with status ${status}: ${err.message}`);
            for (const name of ['Content-Disposition', 'ETag', 'Last-Modified', 'Accept-Ranges', 'Content-Length']) {
              res.removeHeader(name);
            }
            for (const [name, value] of Object.entries(err.headers ?? {})) res.setHeader(name, value);
            res.type('application/json');
            res.status(status).json({
              statusCode: status,
              code: status === 416 ? 'RANGE_NOT_SATISFIABLE' : 'EXPORT_NOT_FOUND',
              message: status === 416 ? 'ช่วงข้อมูลที่ขอไม่ถูกต้อง' : 'ไม่พบไฟล์ หรือไฟล์หมดอายุแล้ว',
              correlationId: getCorrelationId() ?? (res.getHeader('X-Correlation-Id') as string | undefined) ?? 'unknown',
            });
          }
          resolve();
        },
      );
    });
  }

  @Post()
  @RequirePermission('evidence:export')
  @Audit('REQUEST_EVIDENCE_EXPORT', 'EvidenceExports')
  @RateLimit('evidence-export')
  create(@CurrentUser() user: AuthUser, @Body() dto: RequestExportDto) {
    return this.exports.request(user, dto);
  }

  @Get(':id')
  @RequirePermission('evidence:export')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseBigIntPipe) id: bigint) {
    return this.exports.get(user, id);
  }

  @Post(':id/download-ticket')
  @RequirePermission('evidence:download')
  @Audit('DOWNLOAD_EVIDENCE_EXPORT', 'EvidenceExports')
  ticket(@CurrentUser() user: AuthUser, @Param('id', ParseBigIntPipe) id: bigint, @Body() dto: DownloadTicketDto) {
    return this.exports.issueTicket(user, id, dto.fileName);
  }
}
