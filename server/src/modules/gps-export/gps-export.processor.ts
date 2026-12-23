import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, count, desc, eq, gt, gte, inArray, lt, sql } from 'drizzle-orm';
import { mkdir, rename, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { SettingsService } from '../../common/settings/settings.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { Devices, GpsExports, Users } from '../../db/schema';
import { GpsLocations } from '../../db/schema.partitioned';
import { ExportFailure, failureLogReason, failureUserMessage } from '../evidence-export/evidence-export-failure';
import { fileDigest } from '../evidence-export/evidence-media';
import { evidenceStorage } from '../evidence-export/evidence-storage';
import { expireExportFiles, removeFileLogged } from '../evidence-export/export-job-files';
import { ExportRuns, recordExportFailure } from '../evidence-export/export-job-runs';
import { loadRouteRules } from '../tracking/route-rules';
import { gpsExportEnv } from './gps-export-env';
import { GPS_EXPORT_JOBS } from './gps-export-recovery';
import {
  GPS_EXPORT_KEEP_READY_PER_USER,
  GPS_EXPORT_STATUS,
  GPS_EXPORT_TTL_MS,
  byDeviceCode,
  gpsExportFileName,
  writeProgress,
} from './gps-export-rules';
import { writeGpsWorkbook, type GpsPoint, type WorkbookDevice } from './gps-workbook';
import { firstRow, itemAt } from '../../common/validation/present';
import type { DeviceId, GpsExportId, UserId } from '../../db/ids';
import { errorName } from '../../common/errors/describe-error';

export const GPS_EXPORT_BATCH_ROWS = 10_000;
export const GPS_SHUTDOWN_MESSAGE = 'ระบบปิดตัวระหว่างสร้างไฟล์ ให้สั่งใหม่';

const GENERIC_FAILURE = 'สร้างไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง';
const LOW_DISK_MESSAGE = 'พื้นที่เก็บไฟล์ไม่พอ ลองใหม่ภายหลัง';
const TIMEOUT_MESSAGE = 'ใช้เวลานานเกินกำหนด ให้ลดจำนวนกล้องหรือช่วงวัน';
const BYTES_PER_MB = 1024 * 1024;

type ClaimedExport = typeof GpsExports.$inferSelect;

function megabytes(bytes: number): number {
  return Math.floor(bytes / BYTES_PER_MB);
}

@Injectable()
export class GpsExportProcessor {
  private readonly logger = new Logger(GpsExportProcessor.name);
  private readonly runs = new ExportRuns();
  writeWorkbook: typeof writeGpsWorkbook = writeGpsWorkbook;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly settings: SettingsService,
  ) {}

  abortActive(reason: string = GPS_SHUTDOWN_MESSAGE): void {
    this.runs.abortAll(() => new ExportFailure(reason, 'aborted by shutdown'));
  }

  async process(exportId: GpsExportId): Promise<void> {
    if (this.runs.isStopping) {
      this.logger.warn(`Not starting GPS export ${exportId}: worker is stopping, it stays Queued`);
      return;
    }
    const claimed = await this.claim(exportId);
    if (!claimed) {
      this.logger.warn(`Skipping GPS export ${exportId}: not Queued`);
      return;
    }

    const { timeoutMs, timeoutMinutes, minFreeBytes } = gpsExportEnv();
    const run = this.runs.begin(
      exportId,
      timeoutMs,
      () => new ExportFailure(TIMEOUT_MESSAGE, `export timed out after ${timeoutMinutes} minutes`),
    );
    let ready = false;
    try {
      ready = await this.build(claimed, minFreeBytes, run.signal);
    } finally {
      run.end();
    }
    if (ready) {
      await this.keepNewestReady(claimed.RequestedBy).catch((error: unknown) =>
        this.logger.warn(`Could not trim old Ready GPS exports of user ${claimed.RequestedBy}: ${errorName(error)}`),
      );
    }
  }

  private async claim(exportId: GpsExportId): Promise<ClaimedExport | undefined> {
    const [claimed] = await this.db
      .update(GpsExports)
      .set({
        Status: GPS_EXPORT_STATUS.PROCESSING,
        StartedAt: sql`now()`,
        Progress: 0,
        EndAt: sql`least(${GpsExports.EndAt}, now())`,
      })
      .where(and(eq(GpsExports.Id, exportId), eq(GpsExports.Status, GPS_EXPORT_STATUS.QUEUED)))
      .returning();
    return claimed;
  }

  private async build(claimed: ClaimedExport, minFreeBytes: number, signal: AbortSignal): Promise<boolean> {
    const exportId = claimed.Id;
    const storage = evidenceStorage();
    const dir = storage.gpsExportDir();
    let partPath: string | null = null;
    let storedAbsolute: string | null = null;
    let phase = 'disk';
    try {
      signal.throwIfAborted();
      await mkdir(dir, { recursive: true });
      const disk = await statfs(storage.root);
      const freeBytes = disk.bavail * disk.bsize;
      if (freeBytes < minFreeBytes) {
        this.logger.warn(
          `GPS export ${exportId} not started: ${megabytes(freeBytes)} MB free in storage, ${megabytes(minFreeBytes)} MB required`,
        );
        await recordExportFailure(this.db, GPS_EXPORT_JOBS, exportId, LOW_DISK_MESSAGE, this.logger);
        return false;
      }

      phase = 'devices';
      const devices = await this.loadDevices(claimed.DeviceIds);
      const requestedByName = await this.requesterName(claimed.RequestedBy);
      const routeRules = await loadRouteRules(this.settings);

      phase = 'count';
      const total = await this.countPoints(claimed);
      signal.throwIfAborted();

      phase = 'write';
      const fileName = gpsExportFileName({
        fromDate: claimed.FromDate,
        toDate: claimed.ToDate,
        deviceCodes: devices.map((device) => device.code),
      });
      const diskName = fileName.replace(/\.xlsx$/, `_${exportId}.xlsx`);
      const part = join(dir, `${diskName}.part`);
      partPath = part;
      let lastPercent = 0;
      const result = await this.writeWorkbook({
        filePath: part,
        meta: {
          fromDate: claimed.FromDate,
          toDate: claimed.ToDate,
          requestedByName,
          generatedAt: new Date(),
          range: { startAt: claimed.StartAt, endAt: claimed.EndAt },
        },
        devices,
        routeRules,
        readBatches: (device) => this.readBatches(device.deviceId, claimed.StartAt, claimed.EndAt, signal),
        onRows: async (rows) => {
          const percent = writeProgress(rows, total);
          if (percent === lastPercent) return;
          lastPercent = percent;
          await this.db
            .update(GpsExports)
            .set({ Progress: percent })
            .where(and(eq(GpsExports.Id, exportId), eq(GpsExports.Status, GPS_EXPORT_STATUS.PROCESSING)));
        },
        signal,
      });

      phase = 'store';
      const digest = await fileDigest(part);
      const finalAbsolute = join(dir, diskName);
      await rename(part, finalAbsolute);
      partPath = null;
      storedAbsolute = finalAbsolute;

      const completedAt = new Date();
      const [updated] = await this.db
        .update(GpsExports)
        .set({
          Status: GPS_EXPORT_STATUS.READY,
          Progress: 100,
          RowCount: BigInt(result.rowCount),
          FilePath: `gps-exports/${diskName}`,
          FileName: fileName,
          FileSizeBytes: BigInt(digest.size),
          Checksum: digest.sha256,
          CompletedAt: completedAt,
          ExpiresAt: new Date(completedAt.getTime() + GPS_EXPORT_TTL_MS),
        })
        .where(and(eq(GpsExports.Id, exportId), eq(GpsExports.Status, GPS_EXPORT_STATUS.PROCESSING)))
        .returning({ id: GpsExports.Id });
      storedAbsolute = null;
      if (!updated) {
        this.logger.warn(`GPS export ${exportId} is no longer Processing, so its finished file is discarded`);
        await removeFileLogged(finalAbsolute, this.logger, `discarded file of GPS export ${exportId}`);
        return false;
      }
      this.logger.log(`GPS export ${exportId} ready (${result.rowCount} rows, ${digest.size} bytes)`);
      return true;
    } catch (error) {
      this.logger.error(
        `GPS export ${exportId} failed at '${phase}' (${errorName(error)})${failureLogReason(error)}`,
      );
      if (partPath) await removeFileLogged(partPath, this.logger, `partial file of GPS export ${exportId}`);
      if (storedAbsolute) await removeFileLogged(storedAbsolute, this.logger, `file of failed GPS export ${exportId}`);
      await recordExportFailure(this.db, GPS_EXPORT_JOBS, exportId, failureUserMessage(error, GENERIC_FAILURE), this.logger);
      return false;
    }
  }

  private async loadDevices(ids: DeviceId[]): Promise<WorkbookDevice[]> {
    const devices = await this.db
      .select({ deviceId: Devices.Id, code: Devices.DeviceCode, name: Devices.Name })
      .from(Devices)
      .where(inArray(Devices.Id, ids));
    return devices.sort(byDeviceCode);
  }

  private async requesterName(userId: UserId): Promise<string> {
    const user = firstRow(await this.db
      .select({ firstName: Users.FirstName, lastName: Users.LastName })
      .from(Users)
      .where(eq(Users.Id, userId)));
    return `${user.firstName} ${user.lastName}`.trim();
  }

  private async countPoints(claimed: ClaimedExport): Promise<number> {
    const { total } = firstRow(await this.db
      .select({ total: count() })
      .from(GpsLocations)
      .where(
        and(
          inArray(GpsLocations.DeviceId, claimed.DeviceIds),
          eq(GpsLocations.IsValidFix, true),
          gte(GpsLocations.RecordedAt, claimed.StartAt),
          lt(GpsLocations.RecordedAt, claimed.EndAt),
        ),
      ));
    return total;
  }

  private async *readBatches(deviceId: DeviceId, startAt: Date, endAt: Date, signal: AbortSignal): AsyncGenerator<GpsPoint[]> {
    let after: Date | null = null;
    let full = true;
    while (full) {
      signal.throwIfAborted();
      const batch: GpsPoint[] = await this.db
        .select({ at: GpsLocations.RecordedAt, lat: GpsLocations.Lat, lng: GpsLocations.Lng })
        .from(GpsLocations)
        .where(
          and(
            eq(GpsLocations.DeviceId, deviceId),
            eq(GpsLocations.IsValidFix, true),
            gte(GpsLocations.RecordedAt, startAt),
            lt(GpsLocations.RecordedAt, endAt),
            after ? gt(GpsLocations.RecordedAt, after) : undefined,
          ),
        )
        .orderBy(asc(GpsLocations.RecordedAt))
        .limit(GPS_EXPORT_BATCH_ROWS);
      full = batch.length === GPS_EXPORT_BATCH_ROWS;
      if (batch.length > 0) {
        after = itemAt(batch, batch.length - 1).at;
        yield batch;
      }
    }
  }

  private async keepNewestReady(userId: UserId): Promise<void> {
    const older = await this.db
      .select({ id: GpsExports.Id, filePath: GpsExports.FilePath })
      .from(GpsExports)
      .where(and(eq(GpsExports.RequestedBy, userId), eq(GpsExports.Status, GPS_EXPORT_STATUS.READY)))
      .orderBy(desc(GpsExports.CompletedAt), desc(GpsExports.Id))
      .offset(GPS_EXPORT_KEEP_READY_PER_USER);
    const expired = await expireExportFiles(this.db, GPS_EXPORT_JOBS, older, this.logger);
    if (expired) this.logger.log(`Expired ${expired} older Ready GPS export(s) of user ${userId}`);
  }
}
