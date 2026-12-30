import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { AuthUser } from '../../common/auth/auth-user';
import { PermissionCheckService } from '../../common/auth/permission-check.service';
import { AppException } from '../../common/errors/app-exception';
import { ENQUEUE_LIMIT_MS, type EvidenceExportJob } from '../../common/queue/queue.constants';
import { EVIDENCE_EXPORT_QUEUE } from '../../common/queue/queue.module';
import { SettingsService } from '../../common/settings/settings.service';
import { withinTime } from '../../common/time-limit';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { Devices, EvidenceExports } from '../../db/schema';
import { visibleDeviceCondition } from '../devices/device-visibility';
import { streamUrlKey } from '../streaming/url-seal';
import { openDownloadTicket, sealDownloadTicket } from './download-ticket';
import { EVIDENCE_EXPORT_STATUS, assertExportRange, isIncompleteMedia, isReusableExport } from './evidence-export-rules';
import { exportNotFound, resolveReadyFile, userHasLiveGrant } from './export-download';
import { firstRow } from '../../common/validation/present';
import type { EvidenceExportId } from '../../db/ids';

type ExportRow = typeof EvidenceExports.$inferSelect;

export type EvidenceExportView = {
  id: string;
  status: number;
  progress: number;
  fileName: string | null;
  fileSizeBytes: string | null;
  startAt: string;
  endAt: string;
  mediaSeconds: number | null;
  incomplete: boolean;
  expiresAt: string | null;
  errorMessage: string | null;
};

function toView(row: ExportRow): EvidenceExportView {
  return {
    id: String(row.Id),
    status: row.Status,
    progress: row.Progress,
    fileName: row.FileName,
    fileSizeBytes: row.FileSizeBytes === null ? null : String(row.FileSizeBytes),
    startAt: row.StartAt.toISOString(),
    endAt: row.EndAt.toISOString(),
    mediaSeconds: row.MediaSeconds,
    incomplete: isIncompleteMedia(row),
    expiresAt: row.ExpiresAt ? row.ExpiresAt.toISOString() : null,
    errorMessage: row.ErrorMessage,
  };
}

@Injectable()
export class EvidenceExportService {
  private readonly logger = new Logger(EvidenceExportService.name);
  private readonly key = streamUrlKey();

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    @Inject(EVIDENCE_EXPORT_QUEUE) private readonly queue: Queue<EvidenceExportJob> | null,
    private readonly settings: SettingsService,
    private readonly permissions: PermissionCheckService,
  ) {}

  async policy(): Promise<{ maxMinutes: number }> {
    return { maxMinutes: await this.settings.getInt('streaming.download-max-minutes') };
  }

  async request(
    user: AuthUser,
    input: { deviceCode: string; startAt: string; endAt: string; channel?: 1 },
  ): Promise<EvidenceExportView> {
    const channel = input.channel ?? 1;
    const startAt = new Date(input.startAt);
    const endAt = new Date(input.endAt);
    assertExportRange(startAt, endAt, await this.settings.getInt('streaming.download-max-minutes'));
    if (!(await this.settings.getBool('streaming.enabled'))) {
      throw new AppException(403, 'STREAMING_DISABLED', 'ระบบปิดการดูวิดีโอไว้');
    }
    const [device] = await this.db
      .select({ id: Devices.Id, streamingEnabled: Devices.StreamingEnabled })
      .from(Devices)
      .where(and(eq(Devices.DeviceCode, input.deviceCode), eq(Devices.IsDeleted, false), visibleDeviceCondition(user)));
    if (!device) throw new AppException(404, 'DEVICE_NOT_FOUND', 'ไม่พบกล้อง');
    if (!device.streamingEnabled) {
      throw new AppException(403, 'DEVICE_STREAM_DISABLED', 'กล้องนี้ไม่อนุญาตให้ดูภาพ');
    }

    const lockKey = `evidence-export:${device.id}:${channel}:${startAt.toISOString()}:${endAt.toISOString()}`;
    const row = await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
      const candidates = await tx
        .select()
        .from(EvidenceExports)
        .where(
          and(
            eq(EvidenceExports.DeviceId, device.id),
            eq(EvidenceExports.Channel, channel),
            eq(EvidenceExports.StartAt, startAt),
            eq(EvidenceExports.EndAt, endAt),
            inArray(EvidenceExports.Status, [
              EVIDENCE_EXPORT_STATUS.QUEUED,
              EVIDENCE_EXPORT_STATUS.PROCESSING,
              EVIDENCE_EXPORT_STATUS.READY,
            ]),
          ),
        )
        .orderBy(desc(EvidenceExports.Id));
      const reusable = candidates.find((c) => isReusableExport(c));
      if (reusable) return reusable;
      const created = firstRow(await tx
        .insert(EvidenceExports)
        .values({ DeviceId: device.id, Channel: channel, StartAt: startAt, EndAt: endAt, RequestedBy: user.id })
        .returning());
      return created;
    });

    if (row.Status === EVIDENCE_EXPORT_STATUS.QUEUED) await this.enqueue(row.Id);
    return toView(row);
  }

  private async enqueue(id: EvidenceExportId): Promise<void> {
    try {
      if (!this.queue) throw new Error('queue not configured because REDIS_URL is missing');
      await withinTime(ENQUEUE_LIMIT_MS, this.queue.add('export', { exportId: String(id) }, { jobId: `evidence-export-${id}` }));
    } catch (error) {
      this.logger.warn(`Failed to enqueue evidence export ${id}: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  async get(_user: AuthUser, id: EvidenceExportId): Promise<EvidenceExportView> {
    const [row] = await this.db.select().from(EvidenceExports).where(eq(EvidenceExports.Id, id));
    if (!row) throw exportNotFound();
    return toView(row);
  }

  async issueTicket(user: AuthUser, id: EvidenceExportId, fileName: string): Promise<{ url: string; fileName: string }> {
    const [row] = await this.db.select().from(EvidenceExports).where(eq(EvidenceExports.Id, id));
    if (!row) throw exportNotFound();
    await this.readyFile(row);
    const ticket = sealDownloadTicket({ kind: 'evidence-export', exportId: row.Id, userId: user.id, fileName }, this.key);
    return { url: `/api/evidence-exports/download?ticket=${encodeURIComponent(ticket)}`, fileName };
  }

  async openDownload(ticket: string): Promise<{ absolutePath: string; fileName: string; size: number }> {
    const opened = ticket.length > 2048 ? null : openDownloadTicket(ticket, 'evidence-export', this.key);
    if (!opened) throw exportNotFound();
    if (!(await userHasLiveGrant(this.db, this.permissions, opened.userId, 'evidence:download'))) {
      throw new AppException(403, 'FORBIDDEN', 'ไม่มีสิทธิ์ดาวน์โหลดวิดีโอ');
    }
    const [row] = await this.db.select().from(EvidenceExports).where(eq(EvidenceExports.Id, opened.exportId));
    if (!row) throw exportNotFound();
    return { ...await this.readyFile(row), fileName: opened.fileName };
  }

  private readyFile(row: ExportRow): Promise<{ absolutePath: string; fileName: string; size: number }> {
    return resolveReadyFile(
      {
        id: row.Id,
        status: row.Status,
        readyStatus: EVIDENCE_EXPORT_STATUS.READY,
        expiredStatus: EVIDENCE_EXPORT_STATUS.EXPIRED,
        filePath: row.FilePath,
        fileName: row.FileName,
        expiresAt: row.ExpiresAt,
      },
      async () => {
        await this.db
          .update(EvidenceExports)
          .set({ Status: EVIDENCE_EXPORT_STATUS.EXPIRED })
          .where(and(eq(EvidenceExports.Id, row.Id), eq(EvidenceExports.Status, EVIDENCE_EXPORT_STATUS.READY)));
      },
      this.logger,
      'Evidence export',
    );
  }
}
