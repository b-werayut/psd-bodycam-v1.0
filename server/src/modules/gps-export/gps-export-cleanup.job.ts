import { Inject, Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { GpsExportJob } from '../../common/queue/queue.constants';
import { GPS_EXPORT_QUEUE } from '../../common/queue/queue.module';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { ExportCleanupJob } from '../evidence-export/export-job-cleanup';
import { GPS_EXPORT_JOBS } from './gps-export-recovery';

@Injectable()
export class GpsExportCleanupJob extends ExportCleanupJob {
  constructor(
    @Inject(DRIZZLE) db: DrizzleDB,
    @Inject(GPS_EXPORT_QUEUE) queue: Queue<GpsExportJob> | null = null,
  ) {
    super(db, queue, GPS_EXPORT_JOBS);
  }
}
