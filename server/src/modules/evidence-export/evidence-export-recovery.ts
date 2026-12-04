import { EVIDENCE_EXPORT } from '../../common/queue/queue.constants';
import { EvidenceExports } from '../../db/schema';
import { evidenceExportEnv } from './evidence-export-env';
import { evidenceStorage } from './evidence-storage';
import type { ExportJobKind } from './export-job-store';

export const EVIDENCE_EXPORT_JOBS: ExportJobKind = {
  table: EvidenceExports,
  queueName: EVIDENCE_EXPORT,
  label: 'evidence export',
  jobId: (id) => `${EVIDENCE_EXPORT}-${id}`,
  limits: () => evidenceExportEnv(),
  fileDir: () => evidenceStorage().evidenceDir(),
};
