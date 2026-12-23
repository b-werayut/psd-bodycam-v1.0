import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, lte, ne } from 'drizzle-orm';
import { AppException } from '../../common/errors/app-exception';
import { SettingsService } from '../../common/settings/settings.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { GpsLocations } from '../../db/schema.partitioned';
import { Devices, DeviceState } from '../../db/schema';
import { DeviceStatusDisplayService } from '../devices/device-status-display.service';
import { visibleDeviceCondition, type DeviceViewer } from '../devices/device-visibility';
import { buildRoute, toRouteJson } from './route-builder';
import { loadFixActiveSeconds, loadRouteRules } from './route-rules';
import type { DeviceId } from '../../db/ids';

export const ROUTE_READ_CAP = 110_000;

const DEVICE_RETIRED = 4;

export type PositionView = {
  deviceId: string;
  deviceCode: string;
  name: string | null;
  lat: number | null;
  lng: number | null;
  speedKph: number | null;
  heading: number | null;
  lastFixAt: string | null;
  fixValid: boolean | null;
  platformState: 'online' | 'offline' | 'unknown';
  platformStatusFetchedAt: string | null;
};

@Injectable()
export class TrackingReadService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly settings: SettingsService,
    private readonly display: DeviceStatusDisplayService,
  ) {}

  async positions(viewer: DeviceViewer): Promise<{ data: PositionView[]; total: number; fixActiveSeconds: number }> {
    const rows = await this.db
      .select({
        id: Devices.Id,
        vendorDeviceId: Devices.VendorDeviceId,
        deviceCode: Devices.DeviceCode,
        name: Devices.Name,
        lat: DeviceState.LastLat,
        lng: DeviceState.LastLng,
        speedKph: DeviceState.LastSpeedKph,
        heading: DeviceState.LastHeading,
        lastFixAt: DeviceState.LastFixAt,
        fixValid: DeviceState.LastFixValid,
      })
      .from(Devices)
      .leftJoin(DeviceState, eq(DeviceState.DeviceId, Devices.Id))
      .where(and(eq(Devices.IsDeleted, false), ne(Devices.Status, DEVICE_RETIRED), visibleDeviceCondition(viewer)))
      .orderBy(asc(Devices.DeviceCode), asc(Devices.Id));
    const statuses = await this.display.statuses(rows);

    const data = rows.map((row) => {
      const status = statuses.get(String(row.id));
      return {
        deviceId: String(row.id),
        deviceCode: row.deviceCode,
        name: row.name,
        lat: row.lat,
        lng: row.lng,
        speedKph: row.speedKph,
        heading: row.heading,
        lastFixAt: row.lastFixAt?.toISOString() ?? null,
        fixValid: row.fixValid,
        platformState: status?.platformState ?? 'unknown',
        platformStatusFetchedAt: status?.platformStatusFetchedAt ?? null,
      };
    });
    return { data, total: data.length, fixActiveSeconds: await loadFixActiveSeconds(this.settings) };
  }

  private async requireDevice(viewer: DeviceViewer, deviceId: DeviceId) {
    const [device] = await this.db
      .select({ id: Devices.Id, code: Devices.DeviceCode, name: Devices.Name })
      .from(Devices)
      .where(and(eq(Devices.Id, deviceId), eq(Devices.IsDeleted, false), visibleDeviceCondition(viewer)))
      .limit(1);
    if (!device) throw new AppException(404, 'NOT_FOUND', `ไม่พบกล้อง id ${deviceId}`);
    return device;
  }

  async lastFix(viewer: DeviceViewer, deviceId: DeviceId, from: Date, to: Date): Promise<{ lastFixAt: string | null }> {
    await this.requireDevice(viewer, deviceId);
    const [row] = await this.db
      .select({ at: GpsLocations.RecordedAt })
      .from(GpsLocations)
      .where(and(
        eq(GpsLocations.DeviceId, deviceId),
        gte(GpsLocations.RecordedAt, from),
        lte(GpsLocations.RecordedAt, to),
        eq(GpsLocations.IsValidFix, true),
      ))
      .orderBy(desc(GpsLocations.RecordedAt))
      .limit(1);
    return { lastFixAt: row?.at.toISOString() ?? null };
  }

  async deviceHistory(viewer: DeviceViewer, deviceId: DeviceId, from: Date, to: Date, readCap = ROUTE_READ_CAP) {
    const device = await this.requireDevice(viewer, deviceId);

    const rows = await this.db
      .select({
        at: GpsLocations.RecordedAt,
        lat: GpsLocations.Lat,
        lng: GpsLocations.Lng,
        valid: GpsLocations.IsValidFix,
      })
      .from(GpsLocations)
      .where(and(eq(GpsLocations.DeviceId, deviceId), gte(GpsLocations.RecordedAt, from), lte(GpsLocations.RecordedAt, to)))
      .orderBy(asc(GpsLocations.RecordedAt))
      .limit(readCap + 1);
    const truncated = rows.length > readCap;
    const used = truncated ? rows.slice(0, readCap) : rows;
    const valid = used.filter((row) => row.valid);

    const rules = await loadRouteRules(this.settings);
    const route = buildRoute(
      valid.map((row) => ({ at: row.at, lat: row.lat, lng: row.lng })),
      rules,
    );

    return {
      device: { id: String(device.id), code: device.code, name: device.name },
      from: from.toISOString(),
      to: to.toISOString(),
      rules,
      pointCount: valid.length,
      suspectCount: used.length - valid.length,
      staleStartCount: route.staleStartCount,
      spikeCount: route.spikeCount,
      smoothedCount: route.smoothedCount,
      truncated,
      ...toRouteJson(route),
    };
  }
}
