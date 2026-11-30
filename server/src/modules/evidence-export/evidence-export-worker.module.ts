import { Module } from '@nestjs/common';
import { LiveStreamProvider } from '../streaming/live-stream.provider';
import { RecordingProvider } from '../streaming/recording-provider';
import { EvidenceCleanupJob } from './evidence-cleanup.job';
import { EvidenceExportProcessor } from './evidence-export.processor';
import { EvidenceExportWorker } from './evidence-export.worker';

@Module({
  providers: [LiveStreamProvider, RecordingProvider, EvidenceExportProcessor, EvidenceExportWorker, EvidenceCleanupJob],
})
export class EvidenceExportWorkerModule {}
