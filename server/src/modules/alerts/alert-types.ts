import { isSuperAdmin, type RoleCode } from '../../common/auth/permission-catalog';
import type { DeviceId } from '../../db/ids';

export const ALERT_TYPE = {
  DEVICE_VENDOR_MISSING: 13,
} as const;

export type AlertType = (typeof ALERT_TYPE)[keyof typeof ALERT_TYPE];

export const ALERT_SEVERITY = { INFO: 1, WARNING: 2, CRITICAL: 3 } as const;

export const ALERT_STATUS = { NEW: 1, ACKNOWLEDGED: 2, RESOLVED: 3, DISMISSED: 4 } as const;

export const vendorMissingDedupeKey = (deviceId: DeviceId | string) => `13:device:${deviceId}`;

export type AlertAudience = 'admin' | 'operator';

export const ALERT_AUDIENCE: Readonly<Record<AlertType, AlertAudience>> = {
  [ALERT_TYPE.DEVICE_VENDOR_MISSING]: 'admin',
};

export function audienceOf(
  alertType: number,
  audience: Readonly<Record<number, AlertAudience>> = ALERT_AUDIENCE,
): AlertAudience {
  return audience[alertType] ?? 'admin';
}

export function visibleAlertTypes(
  roleCode: RoleCode,
  audience: Readonly<Record<number, AlertAudience>> = ALERT_AUDIENCE,
): number[] {
  return Object.entries(audience)
    .filter(([, who]) => isSuperAdmin(roleCode) || who === 'operator')
    .map(([type]) => Number(type))
    .sort((a, b) => a - b);
}
