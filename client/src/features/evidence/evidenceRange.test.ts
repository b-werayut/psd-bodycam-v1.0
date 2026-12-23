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
    for (const search of ['', 'deviceId=1', 'fromDate=2026-10-27&toDate=2026-11-26', 'fromDate=2026-11-26&toDate=2026-11-27', 'fromDate=2026-11-25&toDate=2026-11-24', 'fromDate=invalid&toDate=2026-11-26', 'fromDate=2026-11-25', 'date=invalid', 'from=invalid']) {
      expect(recordingDatesFromParams(new URLSearchParams(search), NOW)).toBeNull();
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

describe('timelineTargets', () => {
  const range = { from: '2026-11-25T00:00:00Z', to: '2026-11-25T01:40:00Z' };
  const clip = (minute: number, duration = 1) => ({
    startAt: new Date(Date.parse(range.from) + minute * 60000).toISOString(),
    endAt: new Date(Date.parse(range.from) + (minute + duration) * 60000).toISOString(),
    durationSeconds: duration * 60, workOrder: null,
  });

  it('keeps the time scale while expanding targets at both edges and separating nearby clips', () => {
    const files = [clip(0), clip(2), clip(3), clip(12), clip(40, 20), clip(99)];
    const targets = ranges.timelineTargets(files, range, 10);
    expect(targets.map(({ left, right }) => [left, right])).toEqual([[0, 10], [10, 20], [40, 60], [90, 100]]);
    expect(targets[0]!.clips.map(({ left, width }) => [left, width])).toEqual([[0, 1], [2, 1], [3, 1]]);
    expect(targets.flatMap(target => target.clips.map(item => item.file))).toEqual(files);
  });

  it('includes clips that cannot fit near the end, skips out-of-range files and preserves precise mouse targets', () => {
    const files = [clip(-5), clip(90, 5), clip(99), clip(120)];
    expect(ranges.timelineTargets(files, range, 12)).toMatchObject([{ left: 86.5, right: 100 }]);
    expect(ranges.timelineTargets(files, range, 0)).toMatchObject([{ left: 90, right: 95 }, { left: 99, right: 100 }]);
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
