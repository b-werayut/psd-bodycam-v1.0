import { describe, expect, it } from 'vitest';
import { toDeviceView, type DeviceListRow } from './devices.mapper';

const row: DeviceListRow = {
  id: 7n,
  deviceCode: 'CAM-7',
  vendorDeviceId: 'vendor-7',
  name: 'กล้อง 7',
  model: 'MPT',
  serialNo: 'SN7',
  kind: 1,
  status: 1,
  streamingEnabled: true,
  vendorSeenAt: new Date('2026-12-01T00:30:00.000Z'),
  vendorMissingSince: new Date('2026-12-01T01:00:00.000Z'),
  lastFixAt: new Date('2026-12-01T02:00:00.000Z'),
  lastLat: 13.75,
  lastLng: 100.5,
};

describe('toDeviceView', () => {
  it('turns ids and times into strings and takes the screen status', () => {
    expect(toDeviceView(row, { platformState: 'online', platformStatusFetchedAt: '2026-12-01T03:00:00.000Z' })).toEqual({
      id: '7',
      deviceCode: 'CAM-7',
      vendorDeviceId: 'vendor-7',
      name: 'กล้อง 7',
      model: 'MPT',
      serialNo: 'SN7',
      kind: 1,
      status: 1,
      streamingEnabled: true,
      vendorSeenAt: '2026-12-01T00:30:00.000Z',
      vendorMissingSince: '2026-12-01T01:00:00.000Z',
      platformState: 'online',
      platformStatusFetchedAt: '2026-12-01T03:00:00.000Z',
      lastFixAt: '2026-12-01T02:00:00.000Z',
      lastLat: 13.75,
      lastLng: 100.5,
      currentTeam: null,
    });
  });

  it('a camera without a status, fix or missing time shows unknown and nulls', () => {
    expect(toDeviceView({ ...row, vendorSeenAt: null, vendorMissingSince: null, lastFixAt: null, lastLat: null, lastLng: null }, undefined)).toMatchObject({
      vendorMissingSince: null,
      platformState: 'unknown',
      platformStatusFetchedAt: null,
      lastFixAt: null,
      lastLat: null,
      lastLng: null,
    });
  });
});
