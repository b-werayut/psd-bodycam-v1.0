import {
  metersBetween,
  secondsBetween,
  staleRunAt,
  STALE_START_RULES,
  type RoutePoint,
  type StaleStartRules,
} from './stale-start';
import { itemAt } from '../../common/validation/present';

export type { RoutePoint } from './stale-start';

export type RouteRules = {
  stopRadiusM: number;
  stopMinMinutes: number;
  gapSeconds: number;
};

export type LatLng = { lat: number; lng: number };

export type RouteStop = {
  kind: 'stop';
  index: number;
  startAt: Date;
  endAt: Date;
  seconds: number;
  lat: number;
  lng: number;
  noSignalSeconds: number;
  distanceFromPrevM: number;
  distanceFromPrevApprox: boolean;
};

export type RouteGap = {
  kind: 'gap';
  startAt: Date;
  endAt: Date;
  seconds: number;
  from: LatLng;
  to: LatLng;
  distanceM: number;
};

export type RouteEndpoint = { lat: number; lng: number; at: Date };

export type DrawnLine = Array<[number, number]>;

export type BuiltRoute = {
  start: RouteEndpoint | null;
  end: RouteEndpoint | null;
  segments: DrawnLine[];
  gaps: RouteGap[];
  timeline: Array<RouteStop | RouteGap>;
  staleStartCount: number;
  spikeCount: number;
  smoothedCount: number;
  totalDistanceM: number;
  totalDistanceApprox: boolean;
};

export const MAX_DRAWN_POINTS = 10_000;
const INITIAL_EPSILON_M = 5;
const MAX_SIMPLIFY_ROUNDS = 20;

export const SPIKE_RULES = {
  minDistanceM: 250,
  returnRatio: 0.35,
  maxPoints: 3,
  maxSeconds: 300,
  minRoundTripKph: 30,
  contextFactor: 5,
} as const;

export type SpikeRules = { [K in keyof typeof SPIKE_RULES]: number };

function spikeRunAt(
  points: RoutePoint[],
  start: number,
  kept: RoutePoint[],
  rules: SpikeRules,
): number {
  const anchor = itemAt(kept, kept.length - 1);
  let farthest = 0;
  for (let length = 1; length <= rules.maxPoints && start + length < points.length; length += 1) {
    const distance = metersBetween(anchor, itemAt(points, start + length - 1));
    if (distance < rules.minDistanceM) return 0;
    farthest = Math.max(farthest, distance);

    const back = itemAt(points, start + length);
    const seconds = (back.at.getTime() - anchor.at.getTime()) / 1000;
    if (seconds > rules.maxSeconds) return 0;
    if (metersBetween(anchor, back) > farthest * rules.returnRatio) continue;
    if (((2 * farthest) / seconds) * 3.6 < rules.minRoundTripKph) continue;

    const neighbourLegs: number[] = [];
    if (kept.length >= 2) neighbourLegs.push(metersBetween(itemAt(kept, kept.length - 2), anchor));
    const after = points[start + length + 1];
    if (after) neighbourLegs.push(metersBetween(back, after));
    if (neighbourLegs.length === 0) continue;
    if (farthest < rules.contextFactor * Math.max(...neighbourLegs)) continue;

    return length;
  }
  return 0;
}

export function dropSpikes(points: RoutePoint[], rules: SpikeRules = SPIKE_RULES) {
  const kept: RoutePoint[] = [];
  const keptIndex: number[] = [];
  let spikeCount = 0;
  let i = 0;
  while (i < points.length) {
    const run = kept.length > 0 ? spikeRunAt(points, i, kept, rules) : 0;
    if (run > 0) {
      spikeCount += run;
      i += run;
      continue;
    }
    kept.push(itemAt(points, i));
    keptIndex.push(i);
    i += 1;
  }
  return { kept, keptIndex, spikeCount };
}

export function dropStaleStarts(
  points: RoutePoint[],
  gapSeconds: number,
  rules: StaleStartRules = STALE_START_RULES,
) {
  const kept: RoutePoint[] = [];
  const keptIndex: number[] = [];
  let staleStartCount = 0;
  let i = 0;
  while (i < points.length) {
    const startsSignal = i === 0 || secondsBetween(itemAt(points, i - 1).at, itemAt(points, i).at) > gapSeconds;
    const run = startsSignal ? staleRunAt(points, i, rules) : 0;
    if (run > 0) {
      staleStartCount += run;
      i += run;
      continue;
    }
    kept.push(itemAt(points, i));
    keptIndex.push(i);
    i += 1;
  }
  return { kept, keptIndex, staleStartCount };
}

export const SMOOTH_RULES = {
  halfWindow: 2,
  maxStraightness: 0.5,
} as const;

export type SmoothRules = { [K in keyof typeof SMOOTH_RULES]: number };

const medianOfOddCount = (values: number[]) => itemAt([...values].sort((a, b) => a - b), values.length >> 1);

export function smoothStationary(
  points: RoutePoint[],
  gapSeconds: number,
  rules: SmoothRules = SMOOTH_RULES,
) {
  const maxNeighbourMs = 2 * gapSeconds * 1000;
  let smoothedCount = 0;
  const smoothed = points.map((point, i) => {
    let left = 0;
    while (
      left < rules.halfWindow &&
      i - left - 1 >= 0 &&
      point.at.getTime() - itemAt(points, i - left - 1).at.getTime() <= maxNeighbourMs
    ) {
      left += 1;
    }
    let right = 0;
    while (
      right < rules.halfWindow &&
      i + right + 1 < points.length &&
      itemAt(points, i + right + 1).at.getTime() - point.at.getTime() <= maxNeighbourMs
    ) {
      right += 1;
    }
    const half = Math.min(left, right);
    if (half === 0) return point;

    const window = points.slice(i - half, i + half + 1);
    let path = 0;
    for (let j = 1; j < window.length; j += 1) path += metersBetween(itemAt(window, j - 1), itemAt(window, j));
    if (path === 0) return point;
    if (metersBetween(itemAt(window, 0), itemAt(window, window.length - 1)) > path * rules.maxStraightness) {
      return point;
    }

    const lat = medianOfOddCount(window.map((p) => p.lat));
    const lng = medianOfOddCount(window.map((p) => p.lng));
    if (lat === point.lat && lng === point.lng) return point;
    smoothedCount += 1;
    return { at: point.at, lat, lng };
  });
  return { points: smoothed, smoothedCount };
}

type Silence = { startAt: Date; endAt: Date; seconds: number };

function silencesBetween(
  points: RoutePoint[],
  from: number,
  to: number,
  gapSeconds: number,
): Silence[] {
  const out: Silence[] = [];
  for (let i = from + 1; i <= to; i += 1) {
    const seconds = secondsBetween(itemAt(points, i - 1).at, itemAt(points, i).at);
    if (seconds > gapSeconds) out.push({ startAt: itemAt(points, i - 1).at, endAt: itemAt(points, i).at, seconds });
  }
  return out;
}

type Cluster = { first: number; last: number; sumLat: number; sumLng: number; count: number };

function clusterPoints(points: RoutePoint[], radiusM: number) {
  const clusters: Cluster[] = [];
  const clusterOf: number[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const point = itemAt(points, i);
    const current = clusters[clusters.length - 1];
    if (current) {
      const distance = metersBetween(
        { lat: current.sumLat / current.count, lng: current.sumLng / current.count },
        point,
      );
      if (distance <= radiusM) {
        current.last = i;
        current.sumLat += point.lat;
        current.sumLng += point.lng;
        current.count += 1;
        clusterOf.push(clusters.length - 1);
        continue;
      }
    }
    clusters.push({ first: i, last: i, sumLat: point.lat, sumLng: point.lng, count: 1 });
    clusterOf.push(clusters.length - 1);
  }
  return { clusters, clusterOf };
}

type TracedRoute = Omit<BuiltRoute, 'segments'> & { segments: RoutePoint[][] };

export type RouteDistance = { distanceM: number; approx: boolean };

export function buildRoute(raw: RoutePoint[], rules: RouteRules): BuiltRoute {
  const { segments, ...route } = traceRoute(raw, rules);
  return { ...route, segments: simplifySegments(segments) };
}

export function measureRoute(raw: RoutePoint[], rules: RouteRules): RouteDistance {
  const route = traceRoute(raw, rules);
  return { distanceM: route.totalDistanceM, approx: route.totalDistanceApprox };
}

function traceRoute(raw: RoutePoint[], rules: RouteRules): TracedRoute {
  if (raw.length === 0) {
    return {
      start: null,
      end: null,
      segments: [],
      gaps: [],
      timeline: [],
      staleStartCount: 0,
      spikeCount: 0,
      smoothedCount: 0,
      totalDistanceM: 0,
      totalDistanceApprox: false,
    };
  }

  const fresh = dropStaleStarts(raw, rules.gapSeconds);
  const { kept, keptIndex: despikedIndex, spikeCount } = dropSpikes(fresh.kept);
  const keptIndex = despikedIndex.map((i) => itemAt(fresh.keptIndex, i));
  const { points, smoothedCount } = smoothStationary(kept, rules.gapSeconds);
  const silences = (fromKept: number, toKept: number) =>
    silencesBetween(raw, itemAt(keptIndex, fromKept), itemAt(keptIndex, toKept), rules.gapSeconds);

  const minStopSeconds = rules.stopMinMinutes * 60;
  const { clusters, clusterOf } = clusterPoints(points, rules.stopRadiusM);
  const isStop = clusters.map(
    (cluster) => secondsBetween(itemAt(points, cluster.first).at, itemAt(points, cluster.last).at) >= minStopSeconds,
  );

  const centroids = clusters.map((cluster) => ({
    lat: cluster.sumLat / cluster.count,
    lng: cluster.sumLng / cluster.count,
  }));
  const measuredAt = (i: number): LatLng => {
    const cluster = itemAt(clusterOf, i);
    return itemAt(isStop, cluster) ? itemAt(centroids, cluster) : itemAt(points, i);
  };
  const travelled = [0];
  const gapsSoFar = [0];

  const gaps: RouteGap[] = [];
  const segments: RoutePoint[][] = [];
  let segment: RoutePoint[] = [itemAt(points, 0)];
  for (let i = 1; i < points.length; i += 1) {
    const prev = itemAt(points, i - 1);
    const cur = itemAt(points, i);
    const leg = metersBetween(measuredAt(i - 1), measuredAt(i));
    travelled.push(itemAt(travelled, i - 1) + leg);
    gapsSoFar.push(itemAt(gapsSoFar, i - 1));
    const silent = silences(i - 1, i);
    if (silent.length > 0) {
      segments.push(segment);
      segment = [];
      const insideOneStop = itemAt(clusterOf, i - 1) === itemAt(clusterOf, i) && itemAt(isStop, itemAt(clusterOf, i));
      if (!insideOneStop) {
        const startAt = itemAt(silent, 0).startAt;
        const endAt = itemAt(silent, silent.length - 1).endAt;
        gaps.push({
          kind: 'gap',
          startAt,
          endAt,
          seconds: secondsBetween(startAt, endAt),
          from: { lat: prev.lat, lng: prev.lng },
          to: { lat: cur.lat, lng: cur.lng },
          distanceM: Math.round(leg),
        });
        gapsSoFar[i] = itemAt(gapsSoFar, i) + 1;
      }
    }
    segment.push(cur);
  }
  segments.push(segment);

  const stops: RouteStop[] = [];
  let prevStopLast = 0;
  clusters.forEach((cluster, clusterIndex) => {
    if (!itemAt(isStop, clusterIndex)) return;
    const noSignalSeconds = silences(cluster.first, cluster.last).reduce(
      (sum, silence) => sum + silence.seconds,
      0,
    );
    const startAt = itemAt(points, cluster.first).at;
    const endAt = itemAt(points, cluster.last).at;
    stops.push({
      kind: 'stop',
      index: stops.length + 1,
      startAt,
      endAt,
      seconds: secondsBetween(startAt, endAt),
      ...itemAt(centroids, clusterIndex),
      noSignalSeconds,
      distanceFromPrevM: Math.round(itemAt(travelled, cluster.first) - itemAt(travelled, prevStopLast)),
      distanceFromPrevApprox: itemAt(gapsSoFar, cluster.first) > itemAt(gapsSoFar, prevStopLast),
    });
    prevStopLast = cluster.last;
  });

  const timeline = [...stops, ...gaps.filter((gap) => gap.seconds >= minStopSeconds)].sort(
    (a, b) => a.startAt.getTime() - b.startAt.getTime(),
  );

  const first = itemAt(points, 0);
  const last = itemAt(points, points.length - 1);
  return {
    start: { lat: first.lat, lng: first.lng, at: first.at },
    end: { lat: last.lat, lng: last.lng, at: last.at },
    segments,
    gaps,
    timeline,
    staleStartCount: fresh.staleStartCount,
    spikeCount,
    smoothedCount,
    totalDistanceM: Math.round(itemAt(travelled, points.length - 1)),
    totalDistanceApprox: itemAt(gapsSoFar, points.length - 1) > 0,
  };
}

type Xy = [number, number];

function toMeters(point: [number, number], origin: [number, number]): Xy {
  const kx = 111_320 * Math.cos((origin[0] * Math.PI) / 180);
  return [(point[1] - origin[1]) * kx, (point[0] - origin[0]) * 110_540];
}

function distanceToSegment(p: Xy, a: Xy, b: Xy): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSquared));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function douglasPeucker(line: DrawnLine, epsilonM: number): DrawnLine {
  if (line.length <= 2) return line.slice();
  const origin = itemAt(line, 0);
  const xy = line.map((point) => toMeters(point, origin));
  const keep = new Uint8Array(line.length);
  keep[0] = 1;
  keep[line.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, line.length - 1]];
  for (let range = stack.pop(); range; range = stack.pop()) {
    const [start, end] = range;
    const from = itemAt(xy, start);
    const to = itemAt(xy, end);
    let maxDistance = -1;
    let index = -1;
    for (let i = start + 1; i < end; i += 1) {
      const distance = distanceToSegment(itemAt(xy, i), from, to);
      if (distance > maxDistance) {
        maxDistance = distance;
        index = i;
      }
    }
    if (index !== -1 && maxDistance > epsilonM) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }
  return line.filter((_, i) => keep[i] === 1);
}

const countPoints = (lines: DrawnLine[]) => lines.reduce((sum, line) => sum + line.length, 0);

export function simplifySegments(
  segments: RoutePoint[][],
  maxPoints = MAX_DRAWN_POINTS,
): DrawnLine[] {
  return simplifyLines(
    segments.map((segment) => segment.map((point) => [point.lat, point.lng] as [number, number])),
    maxPoints,
  );
}

export function simplifyLines(lines: DrawnLine[], maxPoints = MAX_DRAWN_POINTS): DrawnLine[] {
  let epsilon = INITIAL_EPSILON_M;
  let result = lines.map((line) => douglasPeucker(line, epsilon));
  for (let round = 0; round < MAX_SIMPLIFY_ROUNDS && countPoints(result) > maxPoints; round += 1) {
    epsilon *= 2;
    result = lines.map((line) => douglasPeucker(line, epsilon));
  }
  return result;
}

const iso = (date: Date) => date.toISOString();

const gapJson = (gap: RouteGap) => ({
  kind: 'gap' as const,
  startAt: iso(gap.startAt),
  endAt: iso(gap.endAt),
  seconds: gap.seconds,
  from: gap.from,
  to: gap.to,
  distanceM: gap.distanceM,
});

export function toRouteJson(route: BuiltRoute) {
  return {
    start: route.start ? { lat: route.start.lat, lng: route.start.lng, at: iso(route.start.at) } : null,
    end: route.end ? { lat: route.end.lat, lng: route.end.lng, at: iso(route.end.at) } : null,
    totalDistanceM: route.totalDistanceM,
    totalDistanceApprox: route.totalDistanceApprox,
    segments: route.segments,
    gaps: route.gaps.map(gapJson),
    timeline: route.timeline.map((item) =>
      item.kind === 'stop'
        ? { ...item, startAt: iso(item.startAt), endAt: iso(item.endAt) }
        : gapJson(item),
    ),
  };
}
