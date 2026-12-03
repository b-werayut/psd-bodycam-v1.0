import { describe, expect, it } from 'vitest';

import { hoursText, runningDuration } from './dashboardFormat';

const labels = {
  hours: (value: string) => `${value} h`,
  minutes: (value: string) => `${value} min`,
};

describe('dashboardFormat', () => {
  it('formats seconds as hours with one decimal', () => {
    expect(hoursText(5400)).toBe('1.5');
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
