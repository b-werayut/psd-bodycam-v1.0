import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { copyFile, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SettingsService } from '../../common/settings/settings.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { Devices, EvidenceExports } from '../../db/schema';
import { LiveStreamProvider } from '../streaming/live-stream.provider';
import { RecordingProvider } from '../streaming/recording-provider';
import { evidenceExportEnv } from './evidence-export-env';
import { ExportFailure, logSafe } from './evidence-export-failure';
import { EVIDENCE_EXPORT_STATUS, EXPORT_TTL_MS, exportFileName, segmentProgress } from './evidence-export-rules';
import { evidenceStorage } from './evidence-storage';
import {
  collectSegments,
  defaultMediaDeps,
  fileDigest,
  playbackRequestEnd,
  remuxToMp4,
  type MediaDeps,
} from './evidence-media';
import { coveredSeconds } from './hls-playlist';

const PROGRESS_WRITE_INTERVAL_MS = 2000;
const GENERIC_FAILURE = 'แปลงไฟล์ไม่สำเร็จ';
const THAI = /[฀-๿]/;

export const SHUTDOWN_MESSAGE = 'ระบบหยุดทำงานระหว่างแปลงไฟล์ ให้สั่งใหม่';

function userMessage(error: unknown): string {
  return error instanceof ExportFailure && THAI.test(error.message) ? error.message.slice(0, 500) : GENERIC_FAILURE;
}

function logReason(error: unknown): string {
  const raw = error instanceof ExportFailure ? (error.detail ?? '') : error instanceof Error ? error.message : '';
  return raw ? `: ${logSafe(raw)}` : '';
}

@Injectable()
export class EvidenceExportProcessor {
  private readonly logger = new Logger(EvidenceExportProcessor.name);
  mediaDeps: MediaDeps;
  remux: typeof remuxToMp4 = remuxToMp4;
  private readonly active = new Map<bigint, AbortController>();
  private stopping = false;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly recordings: RecordingProvider,
    private readonly live: LiveStreamProvider,
    private readonly settings: SettingsService,
  ) {
    this.mediaDeps = { ...defaultMediaDeps, assertAllowed: (url) => void this.live.assertAllowed(url) };
  }

  abortActive(reason: string = SHUTDOWN_MESSAGE): void {
    this.stopping = true;
    for (const controller of this.active.values()) controller.abort(new ExportFailure(reason, 'aborted by shutdown'));
  }

  async process(exportId: bigint): Promise<void> {
    if (this.stopping) {
      this.logger.warn(`Not starting evidence export ${exportId}: worker is stopping, it stays Queued`);
      return;
    }
    const [claimed] = await this.db
      .update(EvidenceExports)
      .set({ Status: EVIDENCE_EXPORT_STATUS.PROCESSING, StartedAt: new Date(), Progress: 0 })
      .where(and(eq(EvidenceExports.Id, exportId), eq(EvidenceExports.Status, EVIDENCE_EXPORT_STATUS.QUEUED)))
      .returning();
    if (!claimed) {
      this.logger.warn(`Skipping evidence export ${exportId}: not Queued`);
      return;
    }

    const { ffmpegPath, timeoutMs, timeoutMinutes } = evidenceExportEnv();
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new ExportFailure(`แปลงไฟล์นานเกิน ${Math.max(1, Math.round(timeoutMinutes))} นาที จึงยกเลิก`, `export timed out after ${timeoutMinutes} minutes`)),
      timeoutMs,
    );
    timer.unref();
    this.active.set(exportId, controller);
    let partPath: string | null = null;
    let tempDir: string | null = null;
    let storedAbsolute: string | null = null;
    let phase = 'device';

    try {
      const [device] = await this.db
        .select({
          deviceCode: Devices.DeviceCode,
          vendorDeviceId: Devices.VendorDeviceId,
          streamingEnabled: Devices.StreamingEnabled,
          isDeleted: Devices.IsDeleted,
        })
        .from(Devices)
        .where(eq(Devices.Id, claimed.DeviceId))
        .limit(1);
      if (!device || device.isDeleted) throw new ExportFailure('อุปกรณ์ถูกลบจากระบบแล้ว', 'device missing or deleted');
      if (!device.streamingEnabled) throw new ExportFailure('ผู้ดูแลปิดการดูภาพของกล้องตัวนี้แล้ว', 'streaming disabled for the device');
      if (!(await this.settings.getBool('streaming.enabled'))) throw new ExportFailure('ระบบปิดการดูวิดีโอไว้', 'streaming.enabled is off');

      phase = 'playback';
      const ticket = await this.recordings.requestPlayback(
        device.vendorDeviceId,
        claimed.StartAt,
        playbackRequestEnd(claimed.EndAt, new Date()),
      );
      if (ticket === 'no-recordings') throw new ExportFailure('ไม่พบไฟล์บันทึกในช่วงเวลานี้', 'no recordings in range');

      phase = 'collect';
      const requestedSeconds = (claimed.EndAt.getTime() - claimed.StartAt.getTime()) / 1000;
      const media = await collectSegments(ticket.vendorUrl, requestedSeconds, this.mediaDeps, controller.signal);

      phase = 'remux';
      tempDir = await mkdtemp(join(tmpdir(), 'bodycam-evidence-'));
      const outFile = join(tempDir, 'out.mp4');
      let lastWrite = 0;
      let lastPercent = -1;
      await this.remux({
        media,
        outFile,
        ffmpegPath,
        deps: this.mediaDeps,
        signal: controller.signal,
        onProgress: async (done, total) => {
          const percent = segmentProgress(done, total);
          const now = Date.now();
          if (percent === lastPercent || (now - lastWrite < PROGRESS_WRITE_INTERVAL_MS && done < total)) return;
          lastPercent = percent;
          lastWrite = now;
          await this.db.update(EvidenceExports).set({ Progress: percent }).where(eq(EvidenceExports.Id, exportId));
        },
      });

      phase = 'store';
      const digest = await fileDigest(outFile);
      const fileName = exportFileName({ deviceCode: device.deviceCode, startAt: claimed.StartAt });
      const storage = evidenceStorage();
      const dir = storage.evidenceDir();
      await mkdir(dir, { recursive: true });
      const diskName = fileName.replace(/\.mp4$/, `_${exportId}.mp4`);
      const part = join(dir, `${diskName}.part`);
      partPath = part;
      await copyFile(outFile, part);
      const finalAbsolute = join(dir, diskName);
      await rename(part, finalAbsolute);
      partPath = null;
      storedAbsolute = finalAbsolute;

      const completedAt = new Date();
      const [updated] = await this.db
        .update(EvidenceExports)
        .set({
          Status: EVIDENCE_EXPORT_STATUS.READY,
          Progress: 100,
          FilePath: `evidence/${diskName}`,
          FileName: fileName,
          FileSizeBytes: BigInt(digest.size),
          Checksum: digest.sha256,
          MediaSeconds: Math.round(coveredSeconds(media.segments)),
          CompletedAt: completedAt,
          ExpiresAt: new Date(completedAt.getTime() + EXPORT_TTL_MS),
        })
        .where(and(eq(EvidenceExports.Id, exportId), eq(EvidenceExports.Status, EVIDENCE_EXPORT_STATUS.PROCESSING)))
        .returning({ id: EvidenceExports.Id });
      if (!updated) {
        await rm(storedAbsolute, { force: true }).catch(() => undefined);
        storedAbsolute = null;
      }
      this.logger.log(`Evidence export ${exportId} ready (${media.segments.length} segments, ${digest.size} bytes)`);
    } catch (error) {
      this.logger.error(
        `Evidence export ${exportId} failed at '${phase}' (${error instanceof Error ? error.name : 'error'})${logReason(error)}`,
      );
      if (partPath) await rm(partPath, { force: true }).catch(() => undefined);
      if (storedAbsolute) await rm(storedAbsolute, { force: true }).catch(() => undefined);
      await this.db
        .update(EvidenceExports)
        .set({ Status: EVIDENCE_EXPORT_STATUS.FAILED, ErrorMessage: userMessage(error), CompletedAt: new Date() })
        .where(and(eq(EvidenceExports.Id, exportId), eq(EvidenceExports.Status, EVIDENCE_EXPORT_STATUS.PROCESSING)))
        .catch((dbError: unknown) =>
          this.logger.error(`Could not record failure of evidence export ${exportId} (${dbError instanceof Error ? dbError.name : 'error'})`),
        );
    } finally {
      clearTimeout(timer);
      this.active.delete(exportId);
      if (tempDir) await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
