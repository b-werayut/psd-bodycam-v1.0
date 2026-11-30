import { describe, expect, it } from 'vitest';
import * as ranges from './evidenceRange';

import { dayRange, formatDuration, recordingRangePosition, recordingDatesFromParams, selectableDays } from './evidenceRange';

const NOW = new Date('2026-11-26T08:00:00.000Z');
const fullDay = { from: '2026-11-25T17:00:00.000Z', to: '2026-11-26T17:00:00.000Z' };

describe('playable recording segments', () => {
  it('clips a long recording and preserves coverage with contiguous segments of at most 36 hours', () => {
    const source = { startAt: '2026-11-23T00:00:00.000Z', endAt: '2026-11-27T00:00:00.000Z', durationSeconds: 345600, workOrder: null };
    expect(ranges.playableRecordingSegments([source, source], {
      from: '2026-11-24T06:00:00.000Z', to: '2026-11-26T06:00:00.000Z',
    })).toEqual([
      { startAt: '2026-11-24T06:00:00.000Z', endAt: '2026-11-25T18:00:00.000Z', durationSeconds: 129600, workOrder: null },
      { startAt: '2026-11-25T18:00:00.000Z', endAt: '2026-11-26T06:00:00.000Z', durationSeconds: 43200, workOrder: null },
    ]);
  });

  it('drops intervals outside the filter and retains work-order metadata on clipped segments', () => {
    const workOrder = { id: '1', workOrderNo: 'WO-1' };
    expect(ranges.playableRecordingSegments([
      { startAt: '2026-11-26T01:00:00.000Z', endAt: '2026-11-26T01:30:00.000Z', durationSeconds: 1800, workOrder },
      { startAt: '2026-11-26T00:00:00.000Z', endAt: '2026-11-26T01:10:00.000Z', durationSeconds: 4200, workOrder: null },
    ], { from: '2026-11-26T01:10:00.000Z', to: '2026-11-26T01:20:00.000Z' }))
      .toEqual([{ startAt: '2026-11-26T01:10:00.000Z', endAt: '2026-11-26T01:20:00.000Z', durationSeconds: 600, workOrder }]);
  });
});

describe('recording search windows', () => {
  it('restores date ranges and legacy day/instant links within the 30-day retention window', () => {
    expect(recordingDatesFromParams(new URLSearchParams('date=2026-11-25'), NOW)).toEqual({ fromDay: '2026-11-25', toDay: '2026-11-25' });
    expect(recordingDatesFromParams(new URLSearchParams('fromDate=2026-10-28&toDate=2026-11-26'), NOW)).toEqual({ fromDay: '2026-10-28', toDay: '2026-11-26' });
    expect(recordingDatesFromParams(new URLSearchParams({ from: '2026-11-23T17:00:00Z', to: '2026-11-25T17:00:00Z' }), NOW)).toEqual({ fromDay: '2026-11-24', toDay: '2026-11-25' });
    for (const search of ['fromDate=2026-10-27&toDate=2026-11-26', 'fromDate=2026-11-26&toDate=2026-11-27', 'fromDate=2026-11-25&toDate=2026-11-24', 'fromDate=invalid&toDate=2026-11-26', 'fromDate=2026-11-25', 'date=invalid', 'from=invalid']) {
      expect(recordingDatesFromParams(new URLSearchParams(search), NOW)).toEqual({ fromDay: '2026-11-26', toDay: '2026-11-26' });
    }
    expect(ranges.recordingDateRange({ fromDay: '2026-10-28', toDay: '2026-11-26' }, NOW))
      .toEqual({ from: '2026-10-27T17:00:00.000Z', to: NOW.toISOString() });
  });

  it('positions a recording against a multi-day time window', () => {
    expect(recordingRangePosition({ startAt: '2026-11-24T12:00:00Z', endAt: '2026-11-25T00:00:00Z' },
      { from: '2026-11-24T00:00:00Z', to: '2026-11-26T00:00:00Z' }))
      .toEqual({ left: 25, width: 25 });
  });
});

describe('recordingRangePosition', () => {
  it('positions recordings against the full Bangkok day, including today', () => {
    expect(recordingRangePosition({
      startAt: '2026-11-25T23:00:00.000Z',
      endAt: '2026-11-26T02:00:00.000Z',
    }, fullDay)).toEqual({ left: 25, width: 12.5 });
  });

  it('clips a recording crossing the beginning or end of the selected day', () => {
    const before = recordingRangePosition({
      startAt: '2026-11-25T16:30:00.000Z', endAt: '2026-11-25T17:20:00.000Z',
    }, fullDay);
    expect(before?.left).toBe(0);
    expect(before?.width).toBeCloseTo(1.388889);
    const after = recordingRangePosition({
      startAt: '2026-11-26T16:50:00.000Z', endAt: '2026-11-26T18:00:00.000Z',
    }, fullDay);
    expect(after?.left).toBeCloseTo(99.305556);
    expect(after?.width).toBeCloseTo(0.694444);
  });

  it('does not draw invalid, reversed, or non-overlapping intervals', () => {
    for (const recording of [
      { startAt: 'invalid', endAt: '2026-11-26T02:00:00.000Z' },
      { startAt: '2026-11-26T02:00:00.000Z', endAt: '2026-11-26T01:00:00.000Z' },
      { startAt: '2026-11-25T16:00:00.000Z', endAt: '2026-11-25T17:00:00.000Z' },
    ]) expect(recordingRangePosition(recording, fullDay)).toBeNull();
  });
});

describe('selectableDays', () => {
  it('lists 30 Bangkok dates, today first', () => {
    const days = selectableDays(NOW);
    expect(days).toHaveLength(30);
    expect(days[0]).toBe('2026-11-26');
    expect(days[1]).toBe('2026-11-25');
    expect(days[29]).toBe('2026-10-28');
  });

  it('uses the Bangkok date even when UTC is still yesterday', () => {
    expect(selectableDays(new Date('2026-11-25T20:00:00.000Z'))[0]).toBe('2026-11-26');
  });
});

describe('dayRange', () => {
  it('caps today at now', () => {
    expect(dayRange('2026-11-26', NOW)).toEqual({ from: '2026-11-25T17:00:00.000Z', to: NOW.toISOString() });
  });
  it('gives a past day 00:00-24:00 Bangkok', () => {
    expect(dayRange('2026-11-25', NOW)).toEqual({ from: '2026-11-24T17:00:00.000Z', to: '2026-11-25T17:00:00.000Z' });
  });
});



describe('helpers', () => {
  it('formats durations', () => {
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3725)).toBe('1:02:05');
    expect(formatDuration(null)).toBe('—');
  });

});
