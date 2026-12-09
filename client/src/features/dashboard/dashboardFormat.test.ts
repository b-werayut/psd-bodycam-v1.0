import { describe, expect, it } from 'vitest';

import { runningDuration, usageDuration } from './dashboardFormat';

const labels = {
  hours: (value: string) => `${value} h`,
  minutes: (value: string) => `${value} min`,
};

const usageLabels = {
  hours: (hours: number) => `${hours} h`,
  minutes: (minutes: number) => `${minutes} min`,
  hoursMinutes: (hours: number, minutes: number) => `${hours} h ${minutes} min`,
};

describe('dashboardFormat', () => {
  it('formats usage under an hour as minutes, rounded to the nearest minute', () => {
    expect(usageDuration(0, usageLabels)).toBe('0 min');
    expect(usageDuration(29, usageLabels)).toBe('0 min');
    expect(usageDuration(30, usageLabels)).toBe('1 min');
    expect(usageDuration(3240, usageLabels)).toBe('54 min');
    expect(usageDuration(3569, usageLabels)).toBe('59 min');
  });

  it('formats usage of an hour or more as hours and minutes, dropping zero minutes', () => {
    expect(usageDuration(3570, usageLabels)).toBe('1 h');
    expect(usageDuration(5400, usageLabels)).toBe('1 h 30 min');
    expect(usageDuration(51120, usageLabels)).toBe('14 h 12 min');
    expect(usageDuration(36000, usageLabels)).toBe('10 h');
  });

  it('treats negative or non-finite usage as zero minutes', () => {
    expect(usageDuration(-60, usageLabels)).toBe('0 min');
    expect(usageDuration(Number.NaN, usageLabels)).toBe('0 min');
  });

  it('shows minutes under an hour and hours with padded minutes after that', () => {
    const now = Date.parse('2026-12-02T10:00:00.000Z');
    expect(runningDuration('2026-12-02T09:15:30.000Z', now, labels)).toBe('44 min');
    expect(runningDuration('2026-12-02T07:55:00.000Z', now, labels)).toBe('2:05 h');
  });

  it('treats a future or unreadable start as zero minutes', () => {
    const now = Date.parse('2026-12-02T10:00:00.000Z');
    expect(runningDuration('2026-12-02T11:00:00.000Z', now, labels)).toBe('0 min');
    expect(runningDuration('not a date', now, labels)).toBe('0 min');
  });
});
