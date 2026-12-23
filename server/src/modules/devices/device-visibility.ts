import { isNull, type SQL } from 'drizzle-orm';
import { holdsPermission, isTeamScoped, type PermissionHolder } from '../../common/auth/permission-catalog';
import { Devices } from '../../db/schema';

export type DeviceViewer = PermissionHolder;

export function seesMissingDevices(viewer: DeviceViewer): boolean {
  return !isTeamScoped(viewer.roleCode) && holdsPermission(viewer, 'org:manage');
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
