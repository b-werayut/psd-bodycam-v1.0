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
import { ExportFailure, failureLogReason, failureUserMessage } from './evidence-export-failure';
import {
  EVIDENCE_EXPORT_STATUS,
  EXPORT_TTL_MS,
  exportFileName,
  isIncompleteMedia,
  requestedSecondsOf,
  segmentProgress,
} from './evidence-export-rules';
import { EVIDENCE_EXPORT_JOBS } from './evidence-export-recovery';
import { evidenceStorage } from './evidence-storage';
import {
  collectSegments,
  defaultMediaDeps,
  fileDigest,
  playbackRequestEnd,
  remuxToMp4,
  type MediaDeps,
} from './evidence-media';
import { removeFileLogged } from './export-job-files';
import { ExportRuns, recordExportFailure } from './export-job-runs';
import { coveredSeconds } from './hls-playlist';
import type { EvidenceExportId } from '../../db/ids';
import { errorName } from '../../common/errors/describe-error';

const PROGRESS_WRITE_INTERVAL_MS = 2000;
const GENERIC_FAILURE = 'แปลงไฟล์ไม่สำเร็จ';

export const SHUTDOWN_MESSAGE = 'ระบบหยุดทำงานระหว่างแปลงไฟล์ ให้สั่งใหม่';

@Injectable()
export class EvidenceExportProcessor {
  private readonly logger = new Logger(EvidenceExportProcessor.name);
  mediaDeps: MediaDeps;
  remux: typeof remuxToMp4 = remuxToMp4;
  private readonly runs = new ExportRuns();

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly recordings: RecordingProvider,
    private readonly live: LiveStreamProvider,
    private readonly settings: SettingsService,
  ) {
    this.mediaDeps = { ...defaultMediaDeps, assertAllowed: (url) => void this.live.assertAllowed(url) };
  }

  abortActive(reason: string = SHUTDOWN_MESSAGE): void {
    this.runs.abortAll(() => new ExportFailure(reason, 'aborted by shutdown'));
  }

  async process(exportId: EvidenceExportId): Promise<void> {
    if (this.runs.isStopping) {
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
    const run = this.runs.begin(
      exportId,
      timeoutMs,
      () => new ExportFailure(`แปลงไฟล์นานเกิน ${Math.max(1, Math.round(timeoutMinutes))} นาที จึงยกเลิก`, `export timed out after ${timeoutMinutes} minutes`),
    );
    let partPath: string | null = null;
    let tempDir: string | null = null;
    let storedAbsolute: string | null = null;
    let phase = 'device';

    try {
      run.signal.throwIfAborted();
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
      const requestedSeconds = requestedSecondsOf(claimed);
      const media = await collectSegments(ticket.vendorUrl, requestedSeconds, this.mediaDeps, run.signal);
      const mediaSeconds = Math.round(coveredSeconds(media.segments));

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
        signal: run.signal,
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
          MediaSeconds: mediaSeconds,
          CompletedAt: completedAt,
          ExpiresAt: new Date(completedAt.getTime() + EXPORT_TTL_MS),
        })
        .where(and(eq(EvidenceExports.Id, exportId), eq(EvidenceExports.Status, EVIDENCE_EXPORT_STATUS.PROCESSING)))
        .returning({ id: EvidenceExports.Id });
      if (!updated) {
        await removeFileLogged(storedAbsolute, this.logger, `discarded file of evidence export ${exportId}`);
        storedAbsolute = null;
      }
      this.logger.log(`Evidence export ${exportId} ready (${media.segments.length} segments, ${digest.size} bytes)`);
      if (isIncompleteMedia({ ...claimed, MediaSeconds: mediaSeconds })) {
        this.logger.warn(`Evidence export ${exportId} is shorter than requested: ${mediaSeconds} of ${requestedSeconds} seconds`);
      }
    } catch (error) {
      this.logger.error(
        `Evidence export ${exportId} failed at '${phase}' (${errorName(error)})${failureLogReason(error)}`,
      );
      if (partPath) await removeFileLogged(partPath, this.logger, `partial file of evidence export ${exportId}`);
      if (storedAbsolute) await removeFileLogged(storedAbsolute, this.logger, `file of failed evidence export ${exportId}`);
      await recordExportFailure(this.db, EVIDENCE_EXPORT_JOBS, exportId, failureUserMessage(error, GENERIC_FAILURE), this.logger);
    } finally {
      run.end();
      if (tempDir) await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
