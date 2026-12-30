import { describe, expect, it } from 'vitest';
import {
  RETENTION_BATCH_SIZE,
  RETENTION_MAX_BATCHES,
  nextRunAt,
  partitionsToDrop,
  retentionCutoffs,
  splitByUpperBound,
} from './retention-rules';

const iso = (d: Date) => d.toISOString();

describe('retention rules', () => {
  it('cutoffs for 2026-12-01T05:00Z: gps before 2026-09-01, audit before 2025-12-01, statusHistory 2026-09-01T05:00Z, alerts 2026-09-02T05:00Z, inbox 2026-11-01T05:00Z', () => {
    const c = retentionCutoffs(new Date('2026-12-01T05:00:00.000Z'));
    expect(iso(c.gpsPartitionBefore)).toBe('2026-09-01T00:00:00.000Z');
    expect(iso(c.auditPartitionBefore)).toBe('2025-12-01T00:00:00.000Z');
    expect(iso(c.statusHistory)).toBe('2026-09-01T05:00:00.000Z');
    expect(iso(c.workOrders)).toBe('2026-09-01T05:00:00.000Z');
    expect(iso(c.sessions)).toBe('2026-09-01T05:00:00.000Z');
    expect(iso(c.streams)).toBe('2025-12-01T05:00:00.000Z');
    expect(iso(c.evidenceExports)).toBe('2025-12-01T05:00:00.000Z');
    expect(iso(c.gpsExports)).toBe('2025-12-01T05:00:00.000Z');
    expect(iso(c.alerts)).toBe('2026-09-02T05:00:00.000Z');
    expect(iso(c.inbox)).toBe('2026-11-01T05:00:00.000Z');
    expect(iso(c.callLogs)).toBe('2026-11-01T05:00:00.000Z');
  });

  it('auth code requests cutoff is 30 days', () => {
    expect(iso(retentionCutoffs(new Date('2026-12-01T05:00:00.000Z')).authCodeRequests)).toBe('2026-11-01T05:00:00.000Z');
  });

  it('refresh tokens cutoff is 30 days', () => {
    expect(iso(retentionCutoffs(new Date('2026-12-01T05:00:00.000Z')).refreshTokens)).toBe('2026-11-01T05:00:00.000Z');
  });

  it('notifications cutoff is 90 days', () => {
    expect(iso(retentionCutoffs(new Date('2026-12-01T05:00:00.000Z')).notifications)).toBe('2026-09-02T05:00:00.000Z');
  });

  it('Review Focus 5: 2027-01-15 gives gps before 2026-10-01; 2028-03-31 minus 3 months lands on 2027-12-31 (no overflow into March)', () => {
    expect(iso(retentionCutoffs(new Date('2027-01-15T10:00:00.000Z')).gpsPartitionBefore)).toBe(
      '2026-10-01T00:00:00.000Z',
    );
    expect(iso(retentionCutoffs(new Date('2028-03-31T08:30:00.000Z')).workOrders)).toBe(
      '2027-12-31T08:30:00.000Z',
    );
    expect(iso(retentionCutoffs(new Date('2026-05-31T00:00:00.000Z')).workOrders)).toBe(
      '2026-02-28T00:00:00.000Z',
    );
  });

  it('partitionsToDrop keeps the current month and the 3 previous, drops older, sorted oldest first', () => {
    const names = [
      'GpsLocations_202610',
      'GpsLocations_202608',
      'GpsLocations_202609',
      'GpsLocations_202611',
      'GpsLocations_202607',
      'GpsLocations_202612',
    ];
    const before = retentionCutoffs(new Date('2026-12-01T05:00:00.000Z')).gpsPartitionBefore;
    expect(partitionsToDrop(names, 'GpsLocations', before)).toEqual([
      'GpsLocations_202607',
      'GpsLocations_202608',
    ]);
  });

  it('Review Focus 3: ignores GpsLocations_default, GpsLocations_2026, AuditLogs_202611 for the gps table, and other tables', () => {
    const before = new Date('2026-09-01T00:00:00.000Z');
    const names = [
      'GpsLocations_default',
      'GpsLocations_2026',
      'GpsLocations_202613',
      'GpsLocations_202600',
      'GpsLocations_2026081',
      'xGpsLocations_202601',
      'AuditLogs_202601',
      'GpsLocations_202601',
    ];
    expect(partitionsToDrop(names, 'GpsLocations', before)).toEqual(['GpsLocations_202601']);
    expect(partitionsToDrop(names, 'AuditLogs', before)).toEqual(['AuditLogs_202601']);
  });

  it('splitByUpperBound drops only candidates whose real upper bound is at or before the cutoff and skips the rest, keeping candidate order', () => {
    const before = new Date('2026-09-01T00:00:00.000Z');
    const upperBounds = new Map<string, Date | null>([
      ['GpsLocations_202001', new Date('2026-11-01T00:00:00.000Z')],
      ['GpsLocations_202002', null],
      ['GpsLocations_202607', new Date('2026-08-01T00:00:00.000Z')],
      ['GpsLocations_202608', new Date('2026-09-01T00:00:00.000Z')],
    ]);
    const candidates = [
      'GpsLocations_202001',
      'GpsLocations_202002',
      'GpsLocations_202003',
      'GpsLocations_202607',
      'GpsLocations_202608',
    ];
    expect(splitByUpperBound(candidates, upperBounds, before)).toEqual({
      drop: ['GpsLocations_202607', 'GpsLocations_202608'],
      skipped: ['GpsLocations_202001', 'GpsLocations_202002', 'GpsLocations_202003'],
    });
  });

  it('nextRunAt: 2026-12-01T20:00Z (03:00 Bangkok) → 2026-12-01T20:30Z; 2026-12-01T20:30Z → next day 20:30Z', () => {
    expect(iso(nextRunAt(new Date('2026-12-01T20:00:00.000Z')))).toBe('2026-12-01T20:30:00.000Z');
    expect(iso(nextRunAt(new Date('2026-12-01T20:30:00.000Z')))).toBe('2026-12-02T20:30:00.000Z');
    expect(iso(nextRunAt(new Date('2026-12-01T20:31:00.000Z')))).toBe('2026-12-02T20:30:00.000Z');
    expect(iso(nextRunAt(new Date('2026-12-01T00:00:00.000Z')))).toBe('2026-12-01T20:30:00.000Z');
  });

  it('exposes batch limits', () => {
    expect(RETENTION_BATCH_SIZE).toBe(5000);
    expect(RETENTION_MAX_BATCHES).toBe(200);
  });
});
