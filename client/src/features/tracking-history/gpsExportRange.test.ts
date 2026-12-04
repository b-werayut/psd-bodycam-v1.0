import { describe, expect, it } from 'vitest';

import { bangkokToday, earliestExportDay, initialExportRange } from './gpsExportRange';

const NOW = new Date('2026-12-03T05:00:00Z');

describe('bangkokToday', () => {
  it('names the Bangkok calendar day', () => {
    expect(bangkokToday(NOW)).toBe('2026-12-03');
    expect(bangkokToday(new Date('2026-12-02T18:00:00Z'))).toBe('2026-12-03');
    expect(bangkokToday(new Date('2026-12-02T16:59:59Z'))).toBe('2026-12-02');
  });
});

describe('earliestExportDay', () => {
  it('subtracts three calendar months in Bangkok, like the server', () => {
    expect(earliestExportDay(NOW)).toBe('2026-09-03');
    expect(earliestExportDay(new Date('2026-05-31T05:00:00Z'))).toBe('2026-02-28');
    expect(earliestExportDay(new Date('2028-05-31T05:00:00Z'))).toBe('2028-02-29');
    expect(earliestExportDay(new Date('2026-12-02T18:00:00Z'))).toBe('2026-09-03');
    expect(earliestExportDay(new Date('2027-01-15T05:00:00Z'))).toBe('2026-10-15');
  });
});

describe('initialExportRange', () => {
  it('starts at today without a loaded range', () => {
    expect(initialExportRange(null, null, NOW)).toEqual({ fromDate: '2026-12-03', toDate: '2026-12-03' });
  });

  it('keeps loaded days inside the allowed window', () => {
    expect(initialExportRange('2026-12-01', '2026-12-02', NOW)).toEqual({ fromDate: '2026-12-01', toDate: '2026-12-02' });
  });

  it('clamps loaded days to the allowed window', () => {
    expect(initialExportRange('2026-09-02', '2026-09-03', NOW)).toEqual({ fromDate: '2026-09-03', toDate: '2026-09-03' });
    expect(initialExportRange('2026-12-03', '2026-12-04', NOW)).toEqual({ fromDate: '2026-12-03', toDate: '2026-12-03' });
  });

  it('falls back to today when the loaded days are entirely out of reach', () => {
    expect(initialExportRange('2026-08-01', '2026-08-02', NOW)).toEqual({ fromDate: '2026-12-03', toDate: '2026-12-03' });
  });
});
