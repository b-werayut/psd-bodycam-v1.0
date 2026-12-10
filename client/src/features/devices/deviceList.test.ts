import { describe, expect, it } from 'vitest';

import type { DeviceRow } from './devices.api';
import { filterDevices, parseDeviceTab, statusNote, tabCounts, watchBlock } from './deviceList';

type Seed = Partial<Omit<DeviceRow, 'id' | 'deviceCode'>> & { id: string; deviceCode: string };

function device(overrides: Seed): DeviceRow {
  return {
    name: null,
    vendorDeviceId: overrides.deviceCode,
    model: null,
    serialNo: null,
    status: 1,
    platformState: 'online',
    platformStatusFetchedAt: null,
    vendorSeenAt: null,
    vendorMissingSince: null,
    lastFixAt: null,
    ...overrides,
  } as DeviceRow;
}

const rows = [
  device({ id: '1', deviceCode: 'BC-001', name: 'ทีมช่าง A', serialNo: 'SN-AAA', vendorSeenAt: '2026-12-10T05:00:00.000Z' }),
  device({ id: '2', deviceCode: 'BC-002', platformState: 'offline', vendorSeenAt: '2026-12-10T07:30:00.000Z' }),
  device({ id: '3', deviceCode: 'BC-003', platformState: 'unknown', vendorMissingSince: '2026-12-09T00:00:00.000Z' }),
  device({ id: '4', deviceCode: 'BC-004', vendorDeviceId: 'DSS-XYZ-9', platformState: 'offline' }),
];

describe('tabCounts', () => {
  it('counts every camera, each display state and the ones missing at DSS', () => {
    expect(tabCounts(rows)).toEqual({ all: 4, online: 1, offline: 2, unknown: 1, missing: 1 });
  });

  it('counts zero for an empty list', () => {
    expect(tabCounts([])).toEqual({ all: 0, online: 0, offline: 0, unknown: 0, missing: 0 });
  });
});

describe('filterDevices', () => {
  it('keeps only the chosen tab', () => {
    expect(filterDevices(rows, 'offline', '').map((row) => row.id)).toEqual(['2', '4']);
    expect(filterDevices(rows, 'missing', '').map((row) => row.id)).toEqual(['3']);
    expect(filterDevices(rows, 'all', '')).toHaveLength(4);
  });

  it('matches code, name, serial and DSS id case-insensitively', () => {
    expect(filterDevices(rows, 'all', '  bc-00 ').map((row) => row.id)).toEqual(['1', '2', '3', '4']);
    expect(filterDevices(rows, 'all', 'ช่าง a').map((row) => row.id)).toEqual(['1']);
    expect(filterDevices(rows, 'all', 'sn-aaa').map((row) => row.id)).toEqual(['1']);
    expect(filterDevices(rows, 'all', 'xyz-9').map((row) => row.id)).toEqual(['4']);
  });

  it('applies the tab and the search together', () => {
    expect(filterDevices(rows, 'online', 'BC-002')).toEqual([]);
  });
});

describe('watchBlock', () => {
  it('names why live is not available', () => {
    expect(watchBlock(rows[0]!)).toBeNull();
    expect(watchBlock({ ...rows[0]!, platformState: 'offline' })).toBe('offline');
    expect(watchBlock({ ...rows[0]!, platformState: 'unknown' })).toBe('unknown');
    expect(watchBlock({ ...rows[0]!, status: 4 })).toBe('retired');
    expect(watchBlock({ ...rows[0]!, status: 4, platformState: 'offline' })).toBe('retired');
  });
});

describe('statusNote', () => {
  const now = Date.parse('2026-12-10T12:00:00.000Z');

  it('stays quiet while the status is fresh', () => {
    expect(statusNote({ ...rows[0]!, platformStatusFetchedAt: '2026-12-10T11:59:00.000Z' }, now)).toBeNull();
  });

  it('shows the age once the status is older than two minutes', () => {
    expect(statusNote({ ...rows[0]!, platformStatusFetchedAt: '2026-12-10T11:57:59.000Z' }, now)).toEqual({
      kind: 'stale',
      at: '2026-12-10T11:57:59.000Z',
    });
  });

  it('flags the stored fallback when DSS gave no status', () => {
    expect(statusNote({ ...rows[0]!, platformStatusFetchedAt: null }, now)).toEqual({ kind: 'fallback' });
  });
});

describe('parseDeviceTab', () => {
  it('accepts known tabs and falls back to all', () => {
    expect(parseDeviceTab('offline')).toBe('offline');
    expect(parseDeviceTab('missing')).toBe('missing');
    expect(parseDeviceTab('bogus')).toBe('all');
    expect(parseDeviceTab(null)).toBe('all');
  });
});
