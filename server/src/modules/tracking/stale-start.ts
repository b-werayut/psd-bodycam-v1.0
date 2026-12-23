import { haversineMeters } from '../../common/geo/haversine';
import { itemAt } from '../../common/validation/present';

export type RoutePoint = { at: Date; lat: number; lng: number };

export const STALE_START_RULES = {
  minDistanceM: 250,
  maxPoints: 3,
  maxSeconds: 300,
  minKph: 30,
  contextFactor: 5,
} as const;

export type StaleStartRules = { [K in keyof typeof STALE_START_RULES]: number };

export const secondsBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 1000);

export const metersBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  haversineMeters(a, b);

export function staleRunAt(points: RoutePoint[], start: number, rules: StaleStartRules = STALE_START_RULES): number {
  for (let length = 1; length <= rules.maxPoints; length += 1) {
    const landing = points[start + length];
    if (!landing) return 0;
    const run = points.slice(start, start + length);
    if ((landing.at.getTime() - itemAt(run, 0).at.getTime()) / 1000 > rules.maxSeconds) return 0;
    if (run.some((point) => metersBetween(point, landing) < rules.minDistanceM)) continue;

    const last = itemAt(run, run.length - 1);
    const jump = metersBetween(last, landing);
    const seconds = (landing.at.getTime() - last.at.getTime()) / 1000;
    if ((jump / seconds) * 3.6 < rules.minKph) continue;

    const after = points[start + length + 1];
    if (!after) continue;
    if (jump < rules.contextFactor * metersBetween(landing, after)) continue;
    return length;
  }
  return 0;
}

export function confirmsStaleStartLanding(
  recent: RoutePoint[],
  next: RoutePoint,
  gapSeconds: number,
  firstIsDeviceStart: boolean,
  rules: StaleStartRules = STALE_START_RULES,
): boolean {
  const points = [...recent, next];
  const landing = points.length - 2;
  for (let length = 1; length <= rules.maxPoints; length += 1) {
    const start = landing - length;
    if (start < 0) return false;
    const startsSignal =
      start === 0 ? firstIsDeviceStart : secondsBetween(itemAt(points, start - 1).at, itemAt(points, start).at) > gapSeconds;
    if (startsSignal && staleRunAt(points, start, rules) === length) return true;
  }
  return false;
}
