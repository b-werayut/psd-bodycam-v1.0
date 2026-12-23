import { holdsPermission, isSuperAdmin, type PermissionHolder, type RoleCode } from '../../common/auth/permission-catalog';
import { ALERT_STATUS } from './alert-types';
import type { AlertId, DeviceId } from '../../db/ids';

export const SUPER_ADMIN_ACTOR_LABEL = 'ทีมผู้พัฒนาระบบ';

export type AlertActor = {
  firstName: string | null;
  lastName: string | null;
  username: string;
  roleCode: RoleCode | null;
} | null;

export type AlertViewer = PermissionHolder;

export type AlertAction = 'acknowledge' | 'resolve';

export type AlertRecord = {
  id: AlertId;
  alertType: number;
  severity: number;
  status: number;
  title: string | null;
  message: string | null;
  deviceId: DeviceId | null;
  deviceCode: string | null;
  deviceName: string | null;
  occurredAt: Date;
  acknowledgedAt: Date | null;
  acknowledgedBy: AlertActor;
  resolvedAt: Date | null;
  resolvedBy: AlertActor;
};

export type AlertRow = {
  id: string;
  alertType: number;
  severity: number;
  status: number;
  title: string;
  message: string;
  device: { id: string; code: string | null; name: string | null } | null;
  occurredAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: { name: string } | null;
  resolvedAt: string | null;
  resolvedBy: { name: string } | null;
  resolvedBySystem: boolean;
  availableActions: AlertAction[];
};

export function actorName(actor: AlertActor, viewer: AlertViewer): { name: string } | null {
  if (!actor) return null;
  if (isSuperAdmin(actor.roleCode) && !isSuperAdmin(viewer.roleCode)) return { name: SUPER_ADMIN_ACTOR_LABEL };
  const fullName = [actor.firstName, actor.lastName].filter(Boolean).join(' ').trim();
  return { name: fullName || actor.username };
}

export function alertActions(status: number, viewer: AlertViewer): AlertAction[] {
  if (!holdsPermission(viewer, 'alerts:manage')) return [];
  if (status === ALERT_STATUS.NEW) return ['acknowledge', 'resolve'];
  if (status === ALERT_STATUS.ACKNOWLEDGED) return ['resolve'];
  return [];
}

const iso = (value: Date | null) => (value ? value.toISOString() : null);

export function toAlertRow(record: AlertRecord, viewer: AlertViewer): AlertRow {
  return {
    id: String(record.id),
    alertType: record.alertType,
    severity: record.severity,
    status: record.status,
    title: record.title ?? '',
    message: record.message ?? '',
    device:
      record.deviceId === null
        ? null
        : { id: String(record.deviceId), code: record.deviceCode, name: record.deviceName },
    occurredAt: record.occurredAt.toISOString(),
    acknowledgedAt: iso(record.acknowledgedAt),
    acknowledgedBy: actorName(record.acknowledgedBy, viewer),
    resolvedAt: iso(record.resolvedAt),
    resolvedBy: actorName(record.resolvedBy, viewer),
    resolvedBySystem: record.status === ALERT_STATUS.RESOLVED && record.resolvedBy === null,
    availableActions: alertActions(record.status, viewer),
  };
}
