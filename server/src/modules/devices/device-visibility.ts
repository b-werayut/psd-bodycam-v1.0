import { isNull, type SQL } from 'drizzle-orm';
import { ROLE_SCOPE, type RoleCode } from '../../common/auth/permission-catalog';
import { Devices } from '../../db/schema';

export type DeviceViewer = { roleCode: string; permissions: readonly string[] };

export function seesMissingDevices(viewer: DeviceViewer): boolean {
  if (viewer.roleCode === 'SUPER_ADMIN') return true;
  return ROLE_SCOPE[viewer.roleCode as RoleCode] === 'all' && viewer.permissions.includes('org:manage');
}

export function notMissingDevice(): SQL {
  return isNull(Devices.VendorMissingSince);
}

export function visibleDeviceCondition(viewer: DeviceViewer): SQL | undefined {
  return seesMissingDevices(viewer) ? undefined : notMissingDevice();
}

export function isMissingDevice(device: { vendorMissingSince: Date | null }): boolean {
  return device.vendorMissingSince !== null;
}

export function hiddenFrom(viewer: DeviceViewer, device: { vendorMissingSince: Date | null }): boolean {
  return isMissingDevice(device) && !seesMissingDevices(viewer);
}
