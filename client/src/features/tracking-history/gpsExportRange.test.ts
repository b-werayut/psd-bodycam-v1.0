import { describe, expect, it } from 'vitest';

import { bangkokToday, earliestExportDay, earliestExportStart, initialExportRange, validateExportRange } from './gpsExportRange';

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
  it('leaves both fields empty without a loaded range', () => {
    expect(initialExportRange(null, NOW)).toEqual({ start: '', end: '' });
  });

  it('widens the loaded range to whole minutes so no second of it is lost', () => {
    expect(initialExportRange({ from: '2026-12-01T23:05:43Z', to: '2026-12-02T03:40:16Z' }, NOW))
      .toEqual({ start: '2026-12-02T06:05', end: '2026-12-02T10:41' });
  });

  it('clamps loaded times to retention and now', () => {
    expect(initialExportRange({ from: '2026-09-02T00:00:00Z', to: '2026-12-04T03:00:00Z' }, NOW))
      .toEqual({ start: '2026-09-03T00:00', end: '2026-12-03T12:00' });
  });

  it('leaves both fields empty when the loaded range is entirely out of reach', () => {
    expect(initialExportRange({ from: '2026-08-01T00:00:00Z', to: '2026-08-02T00:00:00Z' }, NOW))
      .toEqual({ start: '', end: '' });
  });

  it('covers a range inside one minute with that whole minute', () => {
    expect(initialExportRange({ from: '2026-12-03T01:00:05Z', to: '2026-12-03T01:00:55Z' }, NOW))
      .toEqual({ start: '2026-12-03T08:00', end: '2026-12-03T08:01' });
  });
});

it('uses the UTC partition boundary when Bangkok midnight falls in an expired partition', () => {
  expect(earliestExportStart(new Date('2026-12-01T03:00:00Z')).toISOString()).toBe('2026-09-01T00:00:00.000Z');
});

describe('validateExportRange', () => {
  const earliest = new Date('2026-09-02T17:00:00Z');

  it.each([
    { start: '', end: '2026-12-03T11:00', field: 'start', error: 'startRequired' },
    { start: '2026-12-03T10:00', end: '', field: 'end', error: 'endRequired' },
    { start: '2026-12-03T12:00:01', end: '2026-12-03T11:00', field: 'start', error: 'future' },
  ])('reports $error on the $field field', ({ start, end, field, error }) => {
    expect(validateExportRange({ start, end }, earliest, NOW)).toEqual({ field, error });
  });
});
