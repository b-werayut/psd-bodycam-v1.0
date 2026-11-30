import { SetMetadata } from '@nestjs/common';

export const AUDIT_KEY = 'auditMeta';

export type AuditMeta = { action: string; resourceType?: string };

export const Audit = (action: string, resourceType?: string) =>
  SetMetadata(AUDIT_KEY, { action, resourceType } satisfies AuditMeta);
