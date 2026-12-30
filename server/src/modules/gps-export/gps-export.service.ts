import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { and, count, desc, eq, gt, gte, inArray, lt, or, sql } from 'drizzle-orm';
import type { AuthUser } from '../../common/auth/auth-user';
import { PermissionCheckService } from '../../common/auth/permission-check.service';
import { AppException } from '../../common/errors/app-exception';
import { paged, type Paged } from '../../common/http/paged';
import { ENQUEUE_LIMIT_MS, gpsExportJobId, type GpsExportJob } from '../../common/queue/queue.constants';
import { GPS_EXPORT_QUEUE } from '../../common/queue/queue.module';
import { withinTime } from '../../common/time-limit';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { Devices, GpsExports } from '../../db/schema';
import { GpsLocations } from '../../db/schema.partitioned';
import { visibleDeviceCondition } from '../devices/device-visibility';
import { openDownloadTicket, sealDownloadTicket } from '../evidence-export/download-ticket';
import { exportNotFound, resolveReadyFile, userHasLiveGrant } from '../evidence-export/export-download';
import { streamUrlKey } from '../streaming/url-seal';
import type { RequestGpsExportDto } from './dto/request-gps-export.dto';
import { GPS_EXPORT_STATUS, GPS_EXPORT_TTL_MS, byDeviceCode, parseExportDays, parseExportInstants } from './gps-export-rules';
import { firstRow } from '../../common/validation/present';
import type { DeviceId, GpsExportId } from '../../db/ids';

type ExportRow = typeof GpsExports.$inferSelect;

const PENDING_STATUSES = [GPS_EXPORT_STATUS.QUEUED, GPS_EXPORT_STATUS.PROCESSING];

export type GpsExportView = {
  id: string;
  status: number;
  progress: number;
  fromDate: string;
  toDate: string;
  startAt: string;
  endAt: string;
  deviceCount: number;
  rowCount: string | null;
  fileName: string | null;
  fileSizeBytes: string | null;
  requestedAt: string;
  expiresAt: string | null;
  errorMessage: string | null;
};

function toView(row: ExportRow): GpsExportView {
  return {
    id: String(row.Id),
    status: row.Status,
    progress: row.Progress,
    fromDate: row.FromDate,
    toDate: row.ToDate,
    startAt: row.StartAt.toISOString(),
    endAt: row.EndAt.toISOString(),
    deviceCount: row.DeviceIds.length,
    rowCount: row.RowCount === null ? null : String(row.RowCount),
    fileName: row.FileName,
    fileSizeBytes: row.FileSizeBytes === null ? null : String(row.FileSizeBytes),
    requestedAt: row.RequestedAt.toISOString(),
    expiresAt: row.ExpiresAt ? row.ExpiresAt.toISOString() : null,
    errorMessage: row.ErrorMessage,
  };
}

function requestRange(dto: RequestGpsExportDto) {
  if (dto.startAt && dto.endAt && dto.fromDate === undefined && dto.toDate === undefined) {
    return { ...parseExportInstants(dto.startAt, dto.endAt), timed: true };
  }
  if (dto.fromDate && dto.toDate && dto.startAt === undefined && dto.endAt === undefined) {
    return { ...parseExportDays(dto.fromDate, dto.toDate), timed: false };
  }
  throw new AppException(400, 'INVALID_RANGE', 'กรุณาระบุวันและเวลาเริ่มต้นกับสิ้นสุดให้ครบ');
}

@Injectable()
export class GpsExportService {
  private readonly logger = new Logger(GpsExportService.name);
  private readonly key = streamUrlKey();

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    @Inject(GPS_EXPORT_QUEUE) private readonly queue: Queue<GpsExportJob> | null,
    private readonly permissions: PermissionCheckService,
  ) {}

  async request(user: AuthUser, dto: RequestGpsExportDto): Promise<GpsExportView> {
    const range = requestRange(dto);
    const wanted: DeviceId[] = dto.deviceIds.map((id) => BigInt(id));
    const devices = await this.db
      .select({ deviceId: Devices.Id, code: Devices.DeviceCode })
      .from(Devices)
      .where(and(inArray(Devices.Id, wanted), eq(Devices.IsDeleted, false), visibleDeviceCondition(user)));
    if (devices.length !== wanted.length) {
      throw new AppException(404, 'DEVICE_NOT_FOUND', 'ไม่พบกล้อง');
    }
    const deviceIds = devices.sort(byDeviceCode).map((d) => d.deviceId);

    const lockKey = `gps-export:user:${user.id}`;
    const row = await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
      const [running] = await tx
        .select({ id: GpsExports.Id })
        .from(GpsExports)
        .where(
          and(
            eq(GpsExports.RequestedBy, user.id),
            inArray(GpsExports.Status, PENDING_STATUSES),
          ),
        )
        .limit(1);
      if (running) {
        throw new AppException(409, 'GPS_EXPORT_IN_PROGRESS', 'มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน');
      }
      if (range.timed) {
        const [point] = await tx
          .select({ at: GpsLocations.RecordedAt })
          .from(GpsLocations)
          .where(and(
            inArray(GpsLocations.DeviceId, deviceIds),
            eq(GpsLocations.IsValidFix, true),
            gte(GpsLocations.RecordedAt, range.startAt),
            lt(GpsLocations.RecordedAt, range.endAt),
          ))
          .limit(1);
        if (!point) {
          throw new AppException(400, 'GPS_EXPORT_NO_DATA', 'ไม่พบข้อมูล GPS ของกล้องที่เลือกในช่วงเวลานี้');
        }
      }
      const created = firstRow(await tx
        .insert(GpsExports)
        .values({
          DeviceIds: deviceIds,
          FromDate: range.fromDate,
          ToDate: range.toDate,
          StartAt: range.startAt,
          EndAt: range.endAt,
          RequestedBy: user.id,
        })
        .returning());
      return created;
    });

    await this.enqueue(row.Id);
    return toView(row);
  }

  private async enqueue(id: GpsExportId): Promise<void> {
    try {
      if (!this.queue) throw new Error('queue not configured because REDIS_URL is missing');
      await withinTime(ENQUEUE_LIMIT_MS, this.queue.add('export', { exportId: String(id) }, { jobId: gpsExportJobId(id) }));
    } catch (error) {
      this.logger.warn(`Failed to enqueue GPS export ${id}: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  async listMine(user: AuthUser, page: number, pageSize: number): Promise<Paged<GpsExportView>> {
    const now = new Date();
    const where = and(
      eq(GpsExports.RequestedBy, user.id),
      or(
        gt(GpsExports.RequestedAt, new Date(now.getTime() - GPS_EXPORT_TTL_MS)),
        gt(GpsExports.ExpiresAt, now),
        inArray(GpsExports.Status, PENDING_STATUSES),
      ),
    );
    const { total } = firstRow(await this.db.select({ total: count() }).from(GpsExports).where(where));
    const rows = await this.db
      .select()
      .from(GpsExports)
      .where(where)
      .orderBy(desc(GpsExports.RequestedAt), desc(GpsExports.Id))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    return paged(rows.map(toView), Number(total), page, pageSize);
  }

  async get(user: AuthUser, id: GpsExportId): Promise<GpsExportView> {
    return toView(await this.ownRow(user, id));
  }

  async issueTicket(user: AuthUser, id: GpsExportId): Promise<{ url: string; fileName: string }> {
    const row = await this.ownRow(user, id);
    const file = await this.readyFile(row);
    const ticket = sealDownloadTicket(
      { kind: 'gps-export', exportId: row.Id, userId: user.id, fileName: file.fileName },
      this.key,
    );
    return { url: `/api/tracking/exports/download?ticket=${encodeURIComponent(ticket)}`, fileName: file.fileName };
  }

  async openDownload(ticket: string): Promise<{ absolutePath: string; fileName: string }> {
    const opened = ticket.length > 2048 ? null : openDownloadTicket(ticket, 'gps-export', this.key);
    if (!opened) throw exportNotFound();
    if (!(await userHasLiveGrant(this.db, this.permissions, opened.userId, 'tracking:export'))) {
      throw new AppException(403, 'FORBIDDEN', 'ไม่มีสิทธิ์ดาวน์โหลดไฟล์');
    }
    const [row] = await this.db.select().from(GpsExports).where(eq(GpsExports.Id, opened.exportId));
    if (!row || row.RequestedBy !== opened.userId) throw exportNotFound();
    const file = await this.readyFile(row);
    return { absolutePath: file.absolutePath, fileName: opened.fileName };
  }

  private async ownRow(user: AuthUser, id: GpsExportId): Promise<ExportRow> {
    const [row] = await this.db
      .select()
      .from(GpsExports)
      .where(and(eq(GpsExports.Id, id), eq(GpsExports.RequestedBy, user.id)));
    if (!row) throw exportNotFound();
    return row;
  }

  private readyFile(row: ExportRow): Promise<{ absolutePath: string; fileName: string; size: number }> {
    return resolveReadyFile(
      {
        id: row.Id,
        status: row.Status,
        readyStatus: GPS_EXPORT_STATUS.READY,
        expiredStatus: GPS_EXPORT_STATUS.EXPIRED,
        filePath: row.FilePath,
        fileName: row.FileName,
        expiresAt: row.ExpiresAt,
      },
      async () => {
        await this.db
          .update(GpsExports)
          .set({ Status: GPS_EXPORT_STATUS.EXPIRED })
          .where(and(eq(GpsExports.Id, row.Id), eq(GpsExports.Status, GPS_EXPORT_STATUS.READY)));
      },
      this.logger,
      'GPS export',
    );
  }
}
