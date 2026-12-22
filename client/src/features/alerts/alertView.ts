import type { StatusTone } from '@/components/command-center/StatusBadge';
import type { Translate } from '@/i18n/LanguageProvider';
import type { AlertRow, AlertStatus } from './alerts.api';

export function parseAlertStatus(raw: string | null): AlertStatus {
  if (raw === '2') return 2;
  if (raw === '3') return 3;
  return 1;
}

export type AlertView = AlertStatus | 'requests';

export function parseAlertView(raw: string | null, canSeeRequests: boolean): AlertView {
  return raw === 'requests' && canSeeRequests ? 'requests' : parseAlertStatus(raw);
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

export function alertCameraText(device: NonNullable<AlertRow['device']>, t: Translate): string {
  if (device.name && device.code && device.name !== device.code) {
    return t('alerts.meta.camera', { code: device.code, name: device.name });
  }
  return t('alerts.meta.cameraCode', { code: device.code ?? device.name ?? device.id });
}
