import { describe, expect, it } from 'vitest';
import { bangkokDayStart, lastBangkokDays, usageByDay, type UsageSession } from './usage-by-day';

const NOW = new Date('2026-12-01T10:00:00Z');

function session(deviceId: number, start: string, end: string | null, idle = false): UsageSession {
  return {
    deviceId: BigInt(deviceId),
    startedAt: new Date(start),
    endedAt: end === null ? null : new Date(end),
    idleOrCharging: idle,
  };
}

describe('bangkokDayStart', () => {
  it('2026-11-30T16:59:59Z is 2026-11-30 Bangkok, 2026-11-30T17:00:00Z is 2026-12-01', () => {
    expect(bangkokDayStart(new Date('2026-11-30T16:59:59Z')).toISOString()).toBe('2026-11-29T17:00:00.000Z');
    expect(bangkokDayStart(new Date('2026-11-30T17:00:00Z')).toISOString()).toBe('2026-11-30T17:00:00.000Z');
  });
});

describe('lastBangkokDays', () => {
  it('returns 7 days oldest first ending today, each 24 h', () => {
    const days = lastBangkokDays(NOW, 7);
    expect(days).toHaveLength(7);
    expect(days.map((d) => d.date)).toEqual([
      '2026-11-25',
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
    ]);
    for (const d of days) {
      expect(d.to.getTime() - d.from.getTime()).toBe(24 * 3600 * 1000);
    }
    expect(days[6]!.from.toISOString()).toBe('2026-11-30T17:00:00.000Z');
  });
});

describe('usageByDay', () => {
  it("a session 23:30–00:30 Bangkok gives 1800 s to each day and counts in both days' sessions", () => {
    const r = usageByDay([session(1, '2026-11-29T16:30:00Z', '2026-11-29T17:30:00Z')], NOW, 7);
    const d29 = r.days.find((d) => d.date === '2026-11-29')!;
    const d30 = r.days.find((d) => d.date === '2026-11-30')!;
    expect(d29).toMatchObject({ usageSeconds: 1800, sessions: 1, camerasUsed: 1 });
    expect(d30).toMatchObject({ usageSeconds: 1800, sessions: 1, camerasUsed: 1 });
    expect(r.totalSessions).toBe(1);
    expect(r.perDevice).toEqual([{ deviceId: 1n, usageSeconds: 3600, sessions: 1 }]);
  });

  it('a session spanning 3 days counts once in perDevice and once in each day', () => {
    const r = usageByDay([session(1, '2026-11-28T10:00:00Z', '2026-11-30T10:00:00Z')], NOW, 7);
    expect(r.perDevice).toEqual([{ deviceId: 1n, usageSeconds: 48 * 3600, sessions: 1 }]);
    const active = r.days.filter((d) => d.sessions > 0);
    expect(active).toHaveLength(3);
    for (const d of active) expect(d.sessions).toBe(1);
  });

  it('a sub-half-second session counts neither as a camera used nor in perDevice', () => {
    const r = usageByDay([session(1, '2026-12-01T01:00:00.000Z', '2026-12-01T01:00:00.400Z')], NOW, 7);
    expect(r.days[6]).toMatchObject({ usageSeconds: 0, camerasUsed: 0 });
    expect(r.perDevice).toEqual([]);
  });

  it('an open session counts up to now', () => {
    const r = usageByDay([session(1, '2026-12-01T09:00:00Z', null)], NOW, 7);
    expect(r.days[6]).toMatchObject({ date: '2026-12-01', usageSeconds: 3600, sessions: 1 });
  });

  it('idle-or-charging sessions are ignored', () => {
    const r = usageByDay([session(1, '2026-12-01T08:00:00Z', '2026-12-01T09:00:00Z', true)], NOW, 7);
    expect(r.days.every((d) => d.usageSeconds === 0 && d.sessions === 0)).toBe(true);
    expect(r.totalSessions).toBe(0);
    expect(r.perDevice).toEqual([]);
  });

  it('a session entirely before the window is ignored; days with nothing are 0 / 0 / 0', () => {
    const r = usageByDay([session(1, '2026-11-01T00:00:00Z', '2026-11-01T05:00:00Z')], NOW, 7);
    expect(r.days).toHaveLength(7);
    for (const d of r.days) {
      expect(d.usageSeconds).toBe(0);
      expect(d.camerasUsed).toBe(0);
      expect(d.sessions).toBe(0);
    }
    expect(r.perDevice).toEqual([]);
  });

  it('camerasUsed counts distinct devices with usage > 0 per day', () => {
    const r = usageByDay(
      [
        session(1, '2026-12-01T01:00:00Z', '2026-12-01T02:00:00Z'),
        session(1, '2026-12-01T03:00:00Z', '2026-12-01T04:00:00Z'),
        session(2, '2026-12-01T01:00:00Z', '2026-12-01T01:30:00Z'),
      ],
      NOW,
      7,
    );
    expect(r.days[6]).toMatchObject({ camerasUsed: 2, sessions: 3, usageSeconds: 9000 });
    expect(r.totalSessions).toBe(3);
  });

  it('perDevice sums the 7 days and sorts desc, ties by deviceId', () => {
    const r = usageByDay(
      [
        session(3, '2026-11-26T01:00:00Z', '2026-11-26T02:00:00Z'),
        session(2, '2026-11-27T01:00:00Z', '2026-11-27T02:00:00Z'),
        session(9, '2026-11-28T01:00:00Z', '2026-11-28T04:00:00Z'),
        session(2, '2026-12-01T01:00:00Z', '2026-12-01T01:30:00Z'),
      ],
      NOW,
      7,
    );
    expect(r.perDevice).toEqual([
      { deviceId: 9n, usageSeconds: 10800, sessions: 1 },
      { deviceId: 2n, usageSeconds: 5400, sessions: 2 },
      { deviceId: 3n, usageSeconds: 3600, sessions: 1 },
    ]);
  });

  it('cameras with equal usage are ordered by deviceId', () => {
    const r = usageByDay(
      [
        session(7, '2026-11-30T01:00:00Z', '2026-11-30T02:00:00Z'),
        session(3, '2026-11-30T03:00:00Z', '2026-11-30T04:00:00Z'),
        session(5, '2026-11-30T05:00:00Z', '2026-11-30T06:00:00Z'),
      ],
      NOW,
      7,
    );
    expect(r.perDevice.map((d) => d.deviceId)).toEqual([3n, 5n, 7n]);
  });
});
