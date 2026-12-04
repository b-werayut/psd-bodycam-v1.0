import { Module } from '@nestjs/common';
import { GpsExportCleanupJob } from './gps-export-cleanup.job';
import { GpsExportProcessor } from './gps-export.processor';
import { GpsExportWorker } from './gps-export.worker';

@Module({
  providers: [GpsExportProcessor, GpsExportWorker, GpsExportCleanupJob],
})
export class GpsExportWorkerModule {}
