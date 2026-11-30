export const DSS_CLIENT = Symbol('DSS_CLIENT');

export type VendorLocation = {
  lat: number;
  lng: number;
  recordedAt: Date | null;
  speedKph: number | null;
};

export type VendorDeviceReading = {
  vendorDeviceId: string;
  online: boolean | null;
  location: VendorLocation | null;
};

export type VendorDevice = {
  vendorDeviceId: string;
  deviceName: string | null;
  vendorType: string | null;
  model: string | null;
  serialNo: string | null;
  online: boolean | null;
};

export type VendorInventory = { devices: VendorDevice[]; complete: boolean; fetchedAt: Date };

export interface DssClient {
  fetchReading(vendorDeviceId: string): Promise<VendorDeviceReading>;
  listDevices(): Promise<VendorInventory>;
}
