import { Inject, Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { spawn } from 'node:child_process';
import type { EvidenceExportJob } from '../../common/queue/queue.constants';
import { EVIDENCE_EXPORT_QUEUE } from '../../common/queue/queue.module';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { evidenceExportEnv } from './evidence-export-env';
import { EVIDENCE_EXPORT_JOBS } from './evidence-export-recovery';
import { EvidenceExportProcessor } from './evidence-export.processor';
import { ExportJobWorker } from './export-job-worker';

@Injectable()
export class EvidenceExportWorker extends ExportJobWorker {
  constructor(
    @Inject(DRIZZLE) db: DrizzleDB,
    processor: EvidenceExportProcessor,
    @Inject(EVIDENCE_EXPORT_QUEUE) queue: Queue<EvidenceExportJob> | null,
  ) {
    super(db, processor, queue, EVIDENCE_EXPORT_JOBS);
  }

  override async onApplicationBootstrap(): Promise<void> {
    this.checkFfmpeg(evidenceExportEnv().ffmpegPath);
    await super.onApplicationBootstrap();
  }

  private checkFfmpeg(path: string): void {
    const probe = spawn(path, ['-version'], { stdio: 'ignore', windowsHide: true });
    probe.on('error', () => {
      this.logger.error(`ffmpeg not found at '${path}', so every MP4 export will fail. Install ffmpeg or set FFMPEG_PATH`);
    });
  }
}
