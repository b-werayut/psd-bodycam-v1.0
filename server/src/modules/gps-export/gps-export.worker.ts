import { Inject, Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { GpsExportJob } from '../../common/queue/queue.constants';
import { GPS_EXPORT_QUEUE } from '../../common/queue/queue.module';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { ExportJobWorker } from '../evidence-export/export-job-worker';
import { GPS_EXPORT_JOBS } from './gps-export-recovery';
import { GpsExportProcessor } from './gps-export.processor';

@Injectable()
export class GpsExportWorker extends ExportJobWorker {
  constructor(
    @Inject(DRIZZLE) db: DrizzleDB,
    processor: GpsExportProcessor,
    @Inject(GPS_EXPORT_QUEUE) queue: Queue<GpsExportJob> | null,
  ) {
    super(db, processor, queue, GPS_EXPORT_JOBS);
  }
}
