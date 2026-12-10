import { DEVICE_STATUS_RETIRED, type DeviceRow } from './devices.api';

export const DEVICE_TABS = ['all', 'online', 'offline', 'unknown', 'missing'] as const;
export type DeviceTab = (typeof DEVICE_TABS)[number];

function inTab(row: DeviceRow, tab: DeviceTab): boolean {
  if (tab === 'all') return true;
  if (tab === 'missing') return row.vendorMissingSince !== null;
  return row.platformState === tab;
}

export function tabCounts(rows: readonly DeviceRow[]): Record<DeviceTab, number> {
  const counts: Record<DeviceTab, number> = { all: 0, online: 0, offline: 0, unknown: 0, missing: 0 };
  for (const row of rows) {
    for (const tab of DEVICE_TABS) if (inTab(row, tab)) counts[tab] += 1;
  }
  return counts;
}

function matches(row: DeviceRow, needle: string): boolean {
  return [row.deviceCode, row.name, row.serialNo, row.vendorDeviceId]
    .some((value) => value?.toLocaleLowerCase().includes(needle));
}

export function filterDevices(rows: readonly DeviceRow[], tab: DeviceTab, search: string): DeviceRow[] {
  const needle = search.trim().toLocaleLowerCase();
  return rows.filter((row) => inTab(row, tab) && (needle === '' || matches(row, needle)));
}

export type WatchBlock = 'retired' | 'offline' | 'unknown';

export function watchBlock(row: DeviceRow): WatchBlock | null {
  if (row.status === DEVICE_STATUS_RETIRED) return 'retired';
  return row.platformState === 'online' ? null : row.platformState;
}

const STATUS_STALE_MS = 120_000;

export type StatusNote = { kind: 'stale'; at: string } | { kind: 'fallback' };

export function statusNote(row: DeviceRow, now: number): StatusNote | null {
  if (row.platformStatusFetchedAt === null) return { kind: 'fallback' };
  return now - Date.parse(row.platformStatusFetchedAt) > STATUS_STALE_MS
    ? { kind: 'stale', at: row.platformStatusFetchedAt }
    : null;
}

export function parseDeviceTab(value: string | null): DeviceTab {
  return DEVICE_TABS.find((tab) => tab === value) ?? 'all';
}
