import { SetMetadata } from '@nestjs/common';

export const AUDIT_KEY = 'auditMeta';

export type AuditMeta = { action: string; resourceType?: string; resourceParam?: string };

export const Audit = (action: string, resourceType?: string, resourceParam?: string) =>
  SetMetadata(AUDIT_KEY, { action, resourceType, resourceParam } satisfies AuditMeta);
