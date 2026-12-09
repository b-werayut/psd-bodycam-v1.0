import { describe, expect, it } from 'vitest';

import { haversineMeters } from '../../common/geo/haversine';
import { measureRoute, type RoutePoint } from '../tracking/route-builder';
import { DailyDistance } from './daily-distance';

const RULES = { stopRadiusM: 50, stopMinMinutes: 5, gapSeconds: 90 };
const BANGKOK_MIDNIGHT = Date.parse('2026-09-01T17:00:00.000Z');
const at = (seconds: number) => new Date(BANGKOK_MIDNIGHT + seconds * 1000);

function drive(fromS: number, toS: number, startLng: number, stepS = 15, metersPerStep = 150): RoutePoint[] {
  const out: RoutePoint[] = [];
  const lngPerMeter = 1 / (111_320 * Math.cos((13.75 * Math.PI) / 180));
  for (let s = fromS, i = 0; s <= toS; s += stepS, i += 1) {
    out.push({ at: at(s), lat: 13.75, lng: startLng + i * metersPerStep * lngPerMeter });
  }
  return out;
}

function meter(points: RoutePoint[]) {
  const distance = new DailyDistance(RULES);
  for (const point of points) distance.add(point);
  return distance.finish();
}

describe('DailyDistance', () => {
  it('has no days without points', () => {
    expect(meter([])).toEqual([]);
  });

  it('measures each Bangkok day with the map rules and counts a leg driven across midnight on the later day', () => {
    const before = drive(-600, -15, 100.5);
    const after = drive(0, 600, before[before.length - 1].lng + 150 / (111_320 * Math.cos((13.75 * Math.PI) / 180)));
    const days = meter([...before, ...after]);

    expect(days.map(({ day, points, firstAt, lastAt }) => ({ day, points, firstAt, lastAt }))).toEqual([
      { day: '2026-09-01', points: before.length, firstAt: before[0].at, lastAt: before[before.length - 1].at },
      { day: '2026-09-02', points: after.length, firstAt: after[0].at, lastAt: after[after.length - 1].at },
    ]);
    const crossing = Math.round(haversineMeters(before[before.length - 1], after[0]));
    expect(days[0].distanceM).toBe(measureRoute(before, RULES).distanceM);
    expect(days[1].distanceM).toBe(measureRoute(after, RULES).distanceM + crossing);
    expect(crossing).toBeGreaterThan(100);
    expect(days.every((day) => !day.approx)).toBe(true);
  });

  it('does not join days across a signal loss such as a camera switched off overnight', () => {
    const evening = drive(-3_600, -3_000, 100.5);
    const morning = drive(30_000, 30_600, 100.6);
    const days = meter([...evening, ...morning]);

    expect(days.map((day) => day.distanceM)).toEqual([measureRoute(evening, RULES).distanceM, measureRoute(morning, RULES).distanceM]);
    expect(days.every((day) => !day.approx)).toBe(true);
  });

  it('marks a day with a signal loss inside it as approximate, like the map', () => {
    const days = meter([...drive(3_600, 4_200, 100.5), ...drive(5_000, 5_600, 100.52)]);

    expect(days).toHaveLength(1);
    expect(days[0]).toMatchObject({ day: '2026-09-02', approx: true });
    expect(days[0].distanceM).toBe(measureRoute([...drive(3_600, 4_200, 100.5), ...drive(5_000, 5_600, 100.52)], RULES).distanceM);
  });

  it('puts 23:59:59 and 00:00:00 Bangkok time in different days', () => {
    const days = meter([
      { at: at(-1), lat: 13.75, lng: 100.5 },
      { at: at(0), lat: 13.75, lng: 100.5 },
    ]);

    expect(days.map((day) => [day.day, day.points, day.distanceM])).toEqual([
      ['2026-09-01', 1, 0],
      ['2026-09-02', 1, 0],
    ]);
  });

  it('keeps returning the same days when finished twice', () => {
    const distance = new DailyDistance(RULES);
    distance.add({ at: at(10), lat: 13.75, lng: 100.5 });
    const first = distance.finish();

    expect(distance.finish()).toEqual(first);
  });
});
