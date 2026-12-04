import { describe, expect, it } from 'vitest';
import { EvidenceExportWorkerModule } from './modules/evidence-export/evidence-export-worker.module';
import { GpsExportWorkerModule } from './modules/gps-export/gps-export-worker.module';
import { IntegrationWorkerModule } from './modules/booking-integration/integration-worker.module';
import { NotificationPushWorkerModule } from './modules/notifications/notification-push-worker.module';
import { TrackingWorkerModule } from './modules/tracking/tracking-worker.module';
import { WorkerModule } from './worker.module';

describe('WorkerModule.forRoles', () => {
  it('the tracking role loads the tracking jobs', () => {
    expect(WorkerModule.forRoles(['tracking']).imports).toContain(TrackingWorkerModule);
    expect(WorkerModule.forRoles(['tracking', 'integration', 'media']).imports).toContain(TrackingWorkerModule);
  });

  it('other roles do not', () => {
    expect(WorkerModule.forRoles(['integration', 'media']).imports).not.toContain(TrackingWorkerModule);
  });

  it('integration role imports IntegrationWorkerModule', () => {
    expect(WorkerModule.forRoles(['integration']).imports).toContain(IntegrationWorkerModule);
    expect(WorkerModule.forRoles(['tracking', 'integration', 'media']).imports).toContain(IntegrationWorkerModule);
    expect(WorkerModule.forRoles(['tracking', 'media']).imports).not.toContain(IntegrationWorkerModule);
  });

  it('media role imports EvidenceExportWorkerModule, other roles do not', () => {
    expect(WorkerModule.forRoles(['media']).imports).toContain(EvidenceExportWorkerModule);
    expect(WorkerModule.forRoles(['tracking', 'integration', 'media']).imports).toContain(EvidenceExportWorkerModule);
    expect(WorkerModule.forRoles(['tracking', 'integration']).imports).not.toContain(EvidenceExportWorkerModule);
  });

  it('media role imports GpsExportWorkerModule, other roles do not', () => {
    expect(WorkerModule.forRoles(['media']).imports).toContain(GpsExportWorkerModule);
    expect(WorkerModule.forRoles(['tracking', 'integration', 'media']).imports).toContain(GpsExportWorkerModule);
    expect(WorkerModule.forRoles(['tracking', 'integration']).imports).not.toContain(GpsExportWorkerModule);
  });

  it('integration role loads the notification push worker', () => {
    expect(WorkerModule.forRoles(['integration']).imports).toContain(NotificationPushWorkerModule);
    expect(WorkerModule.forRoles(['tracking', 'media']).imports).not.toContain(NotificationPushWorkerModule);
  });
});
