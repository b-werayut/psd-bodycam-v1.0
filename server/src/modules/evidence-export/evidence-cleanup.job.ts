import { Inject, Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { EvidenceExportJob } from '../../common/queue/queue.constants';
import { EVIDENCE_EXPORT_QUEUE } from '../../common/queue/queue.module';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { EVIDENCE_EXPORT_JOBS } from './evidence-export-recovery';
import { ExportCleanupJob } from './export-job-cleanup';

@Injectable()
export class EvidenceCleanupJob extends ExportCleanupJob {
  constructor(
    @Inject(DRIZZLE) db: DrizzleDB,
    @Inject(EVIDENCE_EXPORT_QUEUE) queue: Queue<EvidenceExportJob> | null = null,
  ) {
    super(db, queue, EVIDENCE_EXPORT_JOBS);
  }
}
