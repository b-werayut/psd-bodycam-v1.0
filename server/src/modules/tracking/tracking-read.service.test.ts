import { describe, expect, it } from 'vitest';
import type { SettingsService } from '../../common/settings/settings.service';
import type { DrizzleDB } from '../../db/db.types';
import type { DeviceStatusDisplayService } from '../devices/device-status-display.service';
import { TrackingReadService } from './tracking-read.service';

describe('TrackingReadService.positions', () => {
  it('a camera missing from the status lookup shows unknown with no fetch time', async () => {
    const rows = [
      {
        id: 3n,
        vendorDeviceId: 'cam-3',
        deviceCode: 'CAM-3',
        name: null,
        lat: null,
        lng: null,
        speedKph: null,
        heading: null,
        lastFixAt: null,
        fixValid: null,
      },
    ];
    const db = { select: () => ({ from: () => ({ leftJoin: () => ({ where: () => ({ orderBy: async () => rows }) }) }) }) };
    const service = new TrackingReadService(
      db as unknown as DrizzleDB,
      { getInt: async () => 60 } as unknown as SettingsService,
      { statuses: async () => new Map() } as unknown as DeviceStatusDisplayService,
    );

    const { data } = await service.positions({ roleCode: 'SUPER_ADMIN', permissions: [] });

    expect(data).toEqual([
      {
        deviceId: '3',
        deviceCode: 'CAM-3',
        name: null,
        lat: null,
        lng: null,
        speedKph: null,
        heading: null,
        lastFixAt: null,
        fixValid: null,
        platformState: 'unknown',
        platformStatusFetchedAt: null,
      },
    ]);
  });
});
