import type { DeviceDisplayState } from '@/components/status/deviceStateTone';
import type { GpsPoint, PositionRow } from './tracking.api';

export type LiveDevice = {
  id: string;
  deviceCode: string;
  name: string | null;
  lat: number | null;
  lng: number | null;
  speedKph: number | null;
  lastFixAt: string | null;
  platformState: DeviceDisplayState;
  platformStatusFetchedAt: string | null;
  live: boolean;
};

export function devicesFromSnapshot(rows: readonly PositionRow[]): LiveDevice[] {
  return rows.map((row) => ({
    id: row.deviceId,
    deviceCode: row.deviceCode,
    name: row.name,
    lat: row.lat,
    lng: row.lng,
    speedKph: row.speedKph,
    lastFixAt: row.lastFixAt,
    platformState: row.platformState,
    platformStatusFetchedAt: row.platformStatusFetchedAt,
    live: false,
  }));
}

const timeOf = (iso: string | null) => {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
};

export function mergeGpsPoints(devices: readonly LiveDevice[], points: readonly GpsPoint[]): LiveDevice[] {
  const newest = new Map<string, { point: GpsPoint; at: number }>();
  for (const point of points) {
    const at = timeOf(point.recordedAt);
    if (at === null) continue;
    const seen = newest.get(point.deviceId);
    if (!seen || at > seen.at) newest.set(point.deviceId, { point, at });
  }

  let changed = false;
  const next = devices.map((device) => {
    const latest = newest.get(device.id);
    if (!latest) return device;
    const current = timeOf(device.lastFixAt);
    if (current !== null && latest.at <= current) return device;
    const { point } = latest;
    changed = true;
    return {
      ...device,
      lat: point.lat,
      lng: point.lng,
      speedKph: point.speedKph,
      lastFixAt: point.recordedAt,
      live: true,
    };
  });
  return changed ? next : (devices as LiveDevice[]);
}

export function mergeSnapshot(prev: readonly LiveDevice[], snapshot: readonly LiveDevice[]): LiveDevice[] {
  const before = new Map(prev.map((d) => [d.id, d]));
  return snapshot.map((next) => {
    const old = before.get(next.id);
    const oldAt = old ? timeOf(old.lastFixAt) : null;
    const nextAt = timeOf(next.lastFixAt);
    if (!old || oldAt === null || (nextAt !== null && nextAt >= oldAt)) return next;
    return { ...next, lat: old.lat, lng: old.lng, speedKph: old.speedKph, lastFixAt: old.lastFixAt, live: old.live };
  });
}
