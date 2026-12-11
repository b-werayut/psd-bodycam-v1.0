import { describe, expect, it } from 'vitest';
import { HISTORY_MAX_RANGE_DAYS, parseHistoryRange, parseTimeRange } from './history-range';

const now = new Date('2026-11-23T03:00:00Z');
const codeOf = (fn: () => unknown) => {
  try {
    fn();
    return null;
  } catch (error) {
    return (error as { code?: string }).code;
  }
};

describe('parseHistoryRange', () => {
  it('the limit is 35 days', () => {
    expect(HISTORY_MAX_RANGE_DAYS).toBe(35);
  });

  it('accepts exactly 35 days and returns Dates', () => {
    expect(parseHistoryRange('2026-10-19T03:00:00Z', '2026-11-23T03:00:00Z', now)).toEqual({
      from: new Date('2026-10-19T03:00:00Z'),
      to: new Date('2026-11-23T03:00:00Z'),
    });
  });

  it('INVALID_RANGE: unreadable dates, end not after start, 35 days + 1 ms, a start in the future', () => {
    expect(codeOf(() => parseHistoryRange('yesterday', '2026-11-23T03:00:00Z', now))).toBe('INVALID_RANGE');
    expect(codeOf(() => parseHistoryRange('2026-11-23T03:00:00Z', '2026-11-23T03:00:00Z', now))).toBe('INVALID_RANGE');
    expect(codeOf(() => parseHistoryRange('2026-10-19T02:59:59.999Z', '2026-11-23T03:00:00Z', now))).toBe('INVALID_RANGE');
    expect(codeOf(() => parseHistoryRange('2026-11-23T03:06:00Z', '2026-11-23T04:00:00Z', now))).toBe('INVALID_RANGE');
  });

  it('the too-long message names the 35 day limit and points to Export Excel', () => {
    expect(() => parseHistoryRange('2026-10-19T02:59:59.999Z', '2026-11-23T03:00:00Z', now)).toThrow(
      'ดูเส้นทางบนแผนที่ได้ครั้งละไม่เกิน 35 วัน ช่วงที่ยาวกว่านี้ใช้ Export Excel',
    );
  });

  it('a start up to 5 minutes ahead (clock skew) is fine', () => {
    expect(codeOf(() => parseHistoryRange('2026-11-23T03:04:00Z', '2026-11-23T04:00:00Z', now))).toBeNull();
  });
});

describe('parseTimeRange', () => {
  it('accepts any length, also longer than 35 days', () => {
    expect(parseTimeRange('2026-09-01T00:00:00Z', '2026-11-23T03:00:00Z')).toEqual({
      from: new Date('2026-09-01T00:00:00Z'),
      to: new Date('2026-11-23T03:00:00Z'),
    });
  });

  it('INVALID_RANGE: unreadable dates or an end not after the start', () => {
    expect(codeOf(() => parseTimeRange('', '2026-11-23T03:00:00Z'))).toBe('INVALID_RANGE');
    expect(codeOf(() => parseTimeRange('2026-11-23T03:00:00Z', 'soon'))).toBe('INVALID_RANGE');
    expect(codeOf(() => parseTimeRange('2026-11-23T03:00:00Z', '2026-11-23T03:00:00Z'))).toBe('INVALID_RANGE');
  });
});
