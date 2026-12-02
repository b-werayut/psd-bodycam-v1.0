import type { StatusTone } from '@/components/command-center/StatusBadge';
import type { AlertStatus } from './alerts.api';

export function parseAlertStatus(raw: string | null): AlertStatus {
  if (raw === '2') return 2;
  if (raw === '3') return 3;
  return 1;
}

export type SeverityTone = Extract<StatusTone, 'destructive' | 'warning' | 'info'>;

export function severityTone(severity: number): SeverityTone {
  if (severity === 3) return 'destructive';
  if (severity === 2) return 'warning';
  return 'info';
}

export function parsePage(raw: string | null): number {
  const page = Number(raw);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}
